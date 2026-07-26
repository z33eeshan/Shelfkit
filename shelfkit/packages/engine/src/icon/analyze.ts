/**
 * Competitor icon analysis.
 *
 * Same guardrail as the screenshot analyser: abstract signals only — palette,
 * coverage, mark type, background treatment. No competitor icon is ever
 * composited into an exported asset.
 *
 * Everything here is measured from pixels. Where a property cannot be measured
 * honestly (what the mark actually depicts, for instance) it is not reported
 * at all rather than guessed.
 */

import sharp from 'sharp';
import { type RGB, contrastRatio, isDark, rgbToHsl, toHex } from '../color/core.js';
import { quantize, samplePixels } from '../color/palette.js';

/** How a mark reads structurally, which is all a pixel can tell us. */
export type MarkType = 'single-glyph' | 'letterform' | 'compound' | 'detailed';

export interface IconSignals {
  background: RGB;
  backgroundFamily: 'dark' | 'light' | 'brand';
  backgroundStyle: 'flat' | 'gradient';
  /** Fraction of the canvas the mark occupies, 0..1. */
  markCoverage: number;
  markColor: RGB;
  /** Contrast between the mark and its own background. */
  markContrast: number;
  /** Distinct connected shapes in the mark. */
  componentCount: number;
  markType: MarkType;
  /** Whether the mark stays inside the adaptive-icon safe circle. */
  withinSafeCircle: boolean;
}

const SAMPLE = 64;

interface Grid {
  size: number;
  at(x: number, y: number): RGB;
}

async function toGrid(icon: Buffer): Promise<Grid> {
  const { data, info } = await sharp(icon)
    .resize(SAMPLE, SAMPLE, { fit: 'fill' })
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  return {
    size: SAMPLE,
    at(x, y) {
      const i = (y * info.width + x) * ch;
      return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
    },
  };
}

function dist(a: RGB, b: RGB): number {
  return Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
}

/**
 * Estimate the icon's background from a ring just inside the corner radius.
 *
 * Sampling the literal corners would pick up whatever sits outside the
 * rounded mask — usually white or transparency — rather than the icon's own
 * ground.
 */
function backgroundOf(grid: Grid): RGB {
  const inset = Math.round(grid.size * 0.14);
  const samples: RGB[] = [];
  for (let i = inset; i < grid.size - inset; i++) {
    samples.push(grid.at(i, inset), grid.at(i, grid.size - 1 - inset));
    samples.push(grid.at(inset, i), grid.at(grid.size - 1 - inset, i));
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
    } else buckets.set(key, { sum: { ...s }, n: 1 });
  }
  const top = [...buckets.values()].sort((a, b) => b.n - a.n)[0]!;
  return {
    r: Math.round(top.sum.r / top.n),
    g: Math.round(top.sum.g / top.n),
    b: Math.round(top.sum.b / top.n),
  };
}

/** Count connected foreground regions with a flood fill over the mask. */
function countComponents(mask: boolean[][], minSize: number): number {
  const size = mask.length;
  const seen = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  let count = 0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!mask[y]![x] || seen[y]![x]) continue;
      let area = 0;
      const stack: [number, number][] = [[x, y]];
      seen[y]![x] = true;
      while (stack.length > 0) {
        const [cx, cy] = stack.pop()!;
        area++;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          if (!mask[ny]![nx] || seen[ny]![nx]) continue;
          seen[ny]![nx] = true;
          stack.push([nx, ny]);
        }
      }
      // Anti-aliasing throws off single stray pixels; ignore specks.
      if (area >= minSize) count++;
    }
  }
  return count;
}

function classifyMark(components: number, coverage: number): MarkType {
  if (components <= 1) return 'single-glyph';
  if (components <= 3) return coverage < 0.16 ? 'letterform' : 'single-glyph';
  if (components <= 8) return 'compound';
  return 'detailed';
}

export async function analyzeIcon(icon: Buffer): Promise<IconSignals> {
  const grid = await toGrid(icon);
  const background = backgroundOf(grid);
  const threshold = 46;

  const mask = Array.from({ length: grid.size }, () => new Array<boolean>(grid.size).fill(false));
  const foreground: RGB[] = [];
  let insideSafe = 0;
  let outsideSafe = 0;

  const centre = (grid.size - 1) / 2;
  const safeRadius = (grid.size * (66 / 108)) / 2;

  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      const px = grid.at(x, y);
      if (dist(px, background) <= threshold) continue;
      mask[y]![x] = true;
      foreground.push(px);
      const radial = Math.hypot(x - centre, y - centre);
      if (radial <= safeRadius) insideSafe++;
      else outsideSafe++;
    }
  }

  const total = grid.size * grid.size;
  const markCoverage = foreground.length / total;
  const markColor =
    quantize(foreground.length > 0 ? foreground : [background], 1)[0]?.color ?? background;

  // Flat vs gradient: compare the background band at the top against the one
  // at the bottom, away from the mark.
  const band = (row: number) => {
    const px: RGB[] = [];
    for (let x = 0; x < grid.size; x++) px.push(grid.at(x, row));
    return px.reduce((a, p) => a + (p.r + p.g + p.b) / 3, 0) / px.length;
  };
  const topBand = band(Math.round(grid.size * 0.1));
  const bottomBand = band(Math.round(grid.size * 0.9));
  const backgroundStyle = Math.abs(topBand - bottomBand) > 16 ? 'gradient' : 'flat';

  const { s, l } = rgbToHsl(background);
  const backgroundFamily = s > 0.32 && l > 0.18 && l < 0.86 ? 'brand' : isDark(background) ? 'dark' : 'light';

  const components = countComponents(mask, Math.max(3, Math.round(total * 0.0008)));

  return {
    background,
    backgroundFamily,
    backgroundStyle,
    markCoverage,
    markColor,
    markContrast: contrastRatio(markColor, background),
    componentCount: components,
    markType: classifyMark(components, markCoverage),
    // More than a tenth of the mark outside the safe circle would be cropped
    // by some launchers.
    withinSafeCircle: outsideSafe / Math.max(1, insideSafe + outsideSafe) < 0.1,
  };
}

export interface IconCategoryMap {
  icons: IconSignals[];
  paletteStrip: { hex: string; share: number }[];
  backgroundFamilyCounts: { value: string; count: number; share: number }[];
  markTypeCounts: { value: string; count: number; share: number }[];
  meanCoverage: number;
  /** How uniform the category's icons are, 0..1. */
  saturationScore: number;
  /** Plain-language advice for the icon, in the Category Map's voice. */
  differentiation: { categoryNorm: string; contrastMove: string; rationale: string; confidence: number };
  provenanceNote: string;
}

const ICON_PROVENANCE =
  'We measure competitor icons for palette, coverage and mark structure. We never copy an icon into your output.';

function tally(values: string[]): { value: string; count: number; share: number }[] {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count, share: count / values.length }))
    .sort((a, b) => b.count - a.count);
}

const ICON_CONTRAST_MOVES: Record<string, string> = {
  dark: 'a light or brand-colored ground, which separates in a dark search row',
  light: 'a deep or saturated ground, which holds its edge against a white row',
  brand: 'a restrained neutral ground that lets one shape carry the icon',
};

export async function buildIconCategoryMap(icons: Buffer[]): Promise<IconCategoryMap> {
  if (icons.length === 0) throw new Error('Icon analysis needs at least one competitor icon.');

  const signals: IconSignals[] = [];
  const pixels: RGB[] = [];
  for (const icon of icons) {
    signals.push(await analyzeIcon(icon));
    pixels.push(...(await samplePixels(icon, 48)));
  }

  const backgroundFamilyCounts = tally(signals.map((s) => s.backgroundFamily));
  const markTypeCounts = tally(signals.map((s) => s.markType));
  const meanCoverage = signals.reduce((a, s) => a + s.markCoverage, 0) / signals.length;

  const topFamily = backgroundFamilyCounts[0]!;
  const topMark = markTypeCounts[0]!;
  const saturationScore = (topFamily.share + topMark.share) / 2;

  const move = ICON_CONTRAST_MOVES[topFamily.value] ?? 'a deliberately different ground';
  const pct = Math.round(topFamily.share * 100);

  return {
    icons: signals,
    paletteStrip: quantize(pixels, 6).map((e) => ({ hex: e.hex, share: e.share })),
    backgroundFamilyCounts,
    markTypeCounts,
    meanCoverage,
    saturationScore,
    differentiation: {
      categoryNorm: topFamily.value,
      contrastMove: move,
      rationale:
        topFamily.share >= 0.6
          ? `${pct}% of the icons in your category sit on a ${topFamily.value} ground, mostly ${topMark.value.replace('-', ' ')} marks. The open position is ${move}.`
          : `No single ground dominates your category's icons (${pct}% at most), so lead with your own brand color rather than trying to contrast with a norm that is not there.`,
      // Icons are one image each, so evidence accrues per competitor rather
      // than per frame. Full weight at five.
      confidence: Math.min(1, topFamily.share * Math.min(1, icons.length / 5)),
    },
    provenanceNote: ICON_PROVENANCE,
  };
}

export function describeIcon(signals: IconSignals): string {
  return `${signals.markType} · ${signals.backgroundFamily} ${signals.backgroundStyle} ground (${toHex(
    signals.background,
  )}) · ${Math.round(signals.markCoverage * 100)}% coverage · ${signals.markContrast.toFixed(1)}:1`;
}
