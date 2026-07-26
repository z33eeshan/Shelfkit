/**
 * Competitor frame analysis.
 *
 * We derive abstract signals — where the device sits, how it is treated, how
 * much of the frame is copy, what colors dominate — and nothing else. No
 * competitor pixel is ever composited into a user's output, and nothing here
 * retains imagery beyond the analysis call. That constraint is a product
 * decision (F3 guardrails), not an implementation detail, so it lives at the
 * top of the module that would otherwise be tempted to break it.
 */

import sharp from 'sharp';
import type { ArchetypeId } from '../layout/archetypes.js';
import { type RGB, isDark, rgbToHsl, toHex } from '../color/core.js';

export interface FrameSignals {
  width: number;
  height: number;
  /** Estimated canvas color behind the composition. */
  background: RGB;
  backgroundFamily: 'dark' | 'light' | 'brand';
  /** Where the device sits, as fractions of frame height. */
  deviceBand: { start: number; end: number } | null;
  /** Fraction of the frame the device occupies. */
  deviceShare: number;
  /** Fraction of the frame given to copy rather than imagery. */
  textShare: number;
  /** Copy sits above or below the device. */
  textPosition: 'above' | 'below' | 'overlay' | 'none';
  framed: boolean;
  angled: boolean;
  bleedsOffEdge: boolean;
  deviceColumns: number;
  archetype: ArchetypeId;
  /** 0..1 — how confident the classifier is in `archetype`. */
  confidence: number;
}

const SAMPLE_WIDTH = 160;

interface Raster {
  width: number;
  height: number;
  at(x: number, y: number): RGB;
}

async function toRaster(image: Buffer): Promise<Raster> {
  const { data, info } = await sharp(image)
    .resize(SAMPLE_WIDTH, null, { fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  return {
    width: info.width,
    height: info.height,
    at(x, y) {
      const i = (y * info.width + x) * ch;
      return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
    },
  };
}

function dist(a: RGB, b: RGB): number {
  return Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
}

/** Modal color of the frame border — the best available estimate of canvas fill. */
function borderStats(raster: Raster): { background: RGB; variance: number } {
  const samples: RGB[] = [];
  const stepX = Math.max(1, Math.floor(raster.width / 40));
  const stepY = Math.max(1, Math.floor(raster.height / 40));
  for (let x = 0; x < raster.width; x += stepX) {
    samples.push(raster.at(x, 0), raster.at(x, raster.height - 1));
  }
  for (let y = 0; y < raster.height; y += stepY) {
    samples.push(raster.at(0, y), raster.at(raster.width - 1, y));
  }

  const buckets = new Map<number, { sum: RGB; n: number }>();
  for (const s of samples) {
    const key = ((s.r >> 4) << 8) | ((s.g >> 4) << 4) | (s.b >> 4);
    const b = buckets.get(key);
    if (b) {
      b.sum.r += s.r;
      b.sum.g += s.g;
      b.sum.b += s.b;
      b.n++;
    } else {
      buckets.set(key, { sum: { ...s }, n: 1 });
    }
  }
  const top = [...buckets.values()].sort((a, b) => b.n - a.n)[0]!;
  const background = {
    r: Math.round(top.sum.r / top.n),
    g: Math.round(top.sum.g / top.n),
    b: Math.round(top.sum.b / top.n),
  };
  const variance =
    samples.reduce((acc, s) => acc + dist(s, background), 0) / Math.max(1, samples.length);
  return { background, variance };
}

function classifyBackgroundFamily(bg: RGB): 'dark' | 'light' | 'brand' {
  const { s, l } = rgbToHsl(bg);
  if (s > 0.32 && l > 0.18 && l < 0.86) return 'brand';
  return isDark(bg) ? 'dark' : 'light';
}

/** Longest run of consecutive rows satisfying a predicate. */
function longestRun(values: number[], pass: (v: number) => boolean): { start: number; end: number } | null {
  let best: { start: number; end: number } | null = null;
  let start = -1;
  for (let i = 0; i <= values.length; i++) {
    const ok = i < values.length && pass(values[i]!);
    if (ok && start === -1) start = i;
    if (!ok && start !== -1) {
      const run = { start, end: i - 1 };
      if (!best || run.end - run.start > best.end - best.start) best = run;
      start = -1;
    }
  }
  return best;
}

/** Horizontal runs of foreground in one row — used to count device columns. */
function rowRuns(raster: Raster, y: number, bg: RGB, threshold: number): { start: number; end: number }[] {
  const runs: { start: number; end: number }[] = [];
  let start = -1;
  for (let x = 0; x <= raster.width; x++) {
    const on = x < raster.width && dist(raster.at(x, y), bg) > threshold;
    if (on && start === -1) start = x;
    if (!on && start !== -1) {
      runs.push({ start, end: x - 1 });
      start = -1;
    }
  }
  const minWidth = raster.width * 0.12;
  return runs.filter((r) => r.end - r.start >= minWidth);
}

/**
 * Classify one competitor frame into the same eight-archetype vocabulary we
 * compose in. Working in one vocabulary is what makes the Category Map
 * actionable — "your category is 80% centred device" is only useful if we can
 * then build the thing that is not that.
 */
export async function analyzeFrame(image: Buffer): Promise<FrameSignals> {
  const raster = await toRaster(image);
  const meta = await sharp(image).metadata();
  const { background, variance } = borderStats(raster);
  const threshold = 34;

  // Row coverage: what fraction of each row differs from the canvas fill.
  const coverage: number[] = [];
  for (let y = 0; y < raster.height; y++) {
    let on = 0;
    for (let x = 0; x < raster.width; x++) {
      if (dist(raster.at(x, y), background) > threshold) on++;
    }
    coverage.push(on / raster.width);
  }

  // High border variance means the imagery reaches the frame edge — there is
  // no canvas, so this is a full-bleed screen.
  const fullBleed = variance > 46;

  const band = longestRun(coverage, (v) => v >= 0.45);
  const deviceBand = band
    ? { start: band.start / raster.height, end: band.end / raster.height }
    : null;

  // Boundary slope across the band tells us whether the device is rotated.
  let angled = false;
  let deviceColumns = 1;
  if (band) {
    const rows = [band.start + 2, Math.floor((band.start + band.end) / 2), band.end - 2].filter(
      (y) => y > 0 && y < raster.height,
    );
    const lefts: number[] = [];
    for (const y of rows) {
      const runs = rowRuns(raster, y, background, threshold);
      if (runs.length > 0) lefts.push(runs[0]!.start);
      deviceColumns = Math.max(deviceColumns, runs.length);
    }
    if (lefts.length >= 2) {
      const spread = Math.max(...lefts) - Math.min(...lefts);
      angled = spread > raster.width * 0.045;
    }
  }

  const bleedsOffEdge = band ? band.end >= raster.height - Math.max(2, raster.height * 0.02) : false;

  // Copy rows: partially covered rows outside the device band.
  let textRowsAbove = 0;
  let textRowsBelow = 0;
  for (let y = 0; y < raster.height; y++) {
    const c = coverage[y]!;
    const inBand = band ? y >= band.start && y <= band.end : false;
    if (inBand || c < 0.015 || c > 0.55) continue;
    if (band && y < band.start) textRowsAbove++;
    else if (band && y > band.end) textRowsBelow++;
  }
  const textShare = (textRowsAbove + textRowsBelow) / raster.height;
  const deviceShare = band ? (band.end - band.start + 1) / raster.height : 0;

  let textPosition: FrameSignals['textPosition'];
  if (fullBleed) textPosition = 'overlay';
  else if (textRowsAbove === 0 && textRowsBelow === 0) textPosition = 'none';
  else textPosition = textRowsAbove >= textRowsBelow ? 'above' : 'below';

  // Two distinct color bands across the frame indicate a split panel.
  const upperBg = borderStats({
    width: raster.width,
    height: Math.floor(raster.height / 2),
    at: (x, y) => raster.at(x, y),
  }).background;
  const lowerBg = borderStats({
    width: raster.width,
    height: raster.height - Math.floor(raster.height / 2),
    at: (x, y) => raster.at(x, y + Math.floor(raster.height / 2)),
  }).background;
  const splitPanel = !fullBleed && dist(upperBg, lowerBg) > 48;

  let archetype: ArchetypeId;
  let confidence = 0.7;
  if (fullBleed) {
    archetype = 'full-bleed-screen';
    confidence = 0.8;
  } else if (splitPanel) {
    archetype = 'split-panel';
    confidence = 0.65;
  } else if (deviceColumns >= 2) {
    archetype = 'collage';
    confidence = 0.6;
  } else if (angled) {
    archetype = 'angled-device';
    confidence = 0.6;
  } else if (bleedsOffEdge && band) {
    archetype = 'cropped-bleed';
    confidence = 0.75;
  } else if (band && textPosition === 'below') {
    archetype = 'text-below-device';
    confidence = 0.7;
  } else if (band) {
    const topGap = band.start;
    const bottomGap = raster.height - band.end;
    archetype = bottomGap < topGap * 0.5 ? 'text-above-device' : 'centered-device';
    confidence = 0.65;
  } else {
    archetype = 'centered-device';
    confidence = 0.3;
  }

  return {
    width: meta.width ?? raster.width,
    height: meta.height ?? raster.height,
    background,
    backgroundFamily: classifyBackgroundFamily(background),
    deviceBand,
    deviceShare,
    textShare,
    textPosition,
    // A device that stops short of every edge and sits on a plain canvas reads
    // as framed; imagery running to the edge does not.
    framed: !fullBleed && !bleedsOffEdge && deviceShare > 0.2,
    angled,
    bleedsOffEdge,
    deviceColumns,
    archetype,
    confidence,
  };
}

export function describeSignals(signals: FrameSignals): string {
  return [
    `${signals.archetype}`,
    `${signals.backgroundFamily} ground (${toHex(signals.background)})`,
    `${Math.round(signals.textShare * 100)}% copy`,
    signals.angled ? 'angled' : null,
    signals.bleedsOffEdge ? 'bleeds off edge' : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
