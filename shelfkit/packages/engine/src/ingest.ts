/**
 * Screen upload and auto-understanding (F2).
 *
 * Everything here happens before the user has invested any effort, which is
 * the point: a low-resolution upload or a mismatched aspect ratio is cheap to
 * report now and expensive to discover at export.
 */

import sharp, { type Metadata } from 'sharp';
import { type AppScreen, type ScreenKind } from './brief.js';
import { SCREENSHOT_RULES, type DeviceClass } from './spec/play.js';
import { type Palette, extractCombinedPalette } from './color/palette.js';

export interface IngestWarning {
  screenId: string;
  code: 'low-resolution' | 'aspect-mismatch' | 'too-few' | 'too-many' | 'decode-failed';
  message: string;
  /** Blocking warnings stop generation; the rest are advisory. */
  blocking: boolean;
}

export interface IngestResult {
  screens: AppScreen[];
  warnings: IngestWarning[];
  /** The app's own palette — the listing should look like the app. */
  palette: Palette;
}

/** Below this shortest edge, a screen cannot fill a 1080px-wide frame cleanly. */
const MIN_USEFUL_SHORT_EDGE = 640;

interface RowProfile {
  /** Mean luminance per row, 0..255. */
  means: number[];
  /** Mean absolute difference between adjacent rows. */
  deltas: number[];
  width: number;
  height: number;
}

async function rowProfile(data: Buffer): Promise<RowProfile> {
  const { data: raw, info } = await sharp(data)
    .resize(80, null, { fit: 'inside', withoutEnlargement: true })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const means: number[] = [];
  for (let y = 0; y < info.height; y++) {
    let sum = 0;
    for (let x = 0; x < info.width; x++) sum += raw[y * info.width + x]!;
    means.push(sum / info.width);
  }
  const deltas = means.slice(1).map((m, i) => Math.abs(m - means[i]!));
  return { means, deltas, width: info.width, height: info.height };
}

/**
 * Classify a screen by its vertical structure.
 *
 * Heuristic, and deliberately conservative: the classification only steers
 * narrative order and caption fallbacks, so a wrong guess costs a suggestion,
 * never a broken frame. Anything it is not confident about stays `unknown`.
 */
function classify(profile: RowProfile): ScreenKind {
  const { means, deltas } = profile;
  if (means.length < 8) return 'unknown';

  const overallStd = Math.sqrt(
    means.reduce((a, m) => a + (m - means.reduce((x, y) => x + y, 0) / means.length) ** 2, 0) / means.length,
  );

  // A list is periodic: repeated rows produce evenly-spaced delta spikes.
  const threshold = Math.max(4, overallStd * 0.6);
  const spikes: number[] = [];
  deltas.forEach((d, i) => {
    if (d > threshold) spikes.push(i);
  });
  if (spikes.length >= 4) {
    const gaps = spikes.slice(1).map((s, i) => s - spikes[i]!);
    const meanGap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const gapStd = Math.sqrt(gaps.reduce((a, g) => a + (g - meanGap) ** 2, 0) / gaps.length);
    if (meanGap >= 2 && gapStd / meanGap < 0.45) {
      // Very regular, low-contrast rows read as settings; busier ones as a list.
      return overallStd < 14 ? 'settings' : 'list';
    }
  }

  // Large uniform expanse with one busy band is the shape of an empty state.
  const quietRows = means.filter((m, i) => (deltas[i] ?? 0) < 2).length / means.length;
  if (quietRows > 0.82) return 'empty';
  if (quietRows > 0.62) return 'onboarding';
  if (overallStd > 18) return 'detail';
  return 'unknown';
}

/** Detect a status bar: a thin, near-uniform band at the very top. */
function detectStatusBar(profile: RowProfile, fullHeight: number): number | null {
  const bandRows = Math.max(2, Math.round(profile.height * 0.05));
  const band = profile.means.slice(0, bandRows);
  const below = profile.means.slice(bandRows, bandRows * 3);
  if (band.length === 0 || below.length === 0) return null;

  const bandMean = band.reduce((a, b) => a + b, 0) / band.length;
  const bandSpread = Math.max(...band) - Math.min(...band);
  const belowMean = below.reduce((a, b) => a + b, 0) / below.length;

  if (bandSpread < 12 && Math.abs(bandMean - belowMean) > 6) {
    return Math.round((bandRows / profile.height) * fullHeight);
  }
  return null;
}

export interface IngestOptions {
  /** Target device class, used for the aspect-ratio warning. */
  target?: DeviceClass;
}

export async function ingestScreens(
  uploads: { id?: string; data: Buffer }[],
  options: IngestOptions = {},
): Promise<IngestResult> {
  const screens: AppScreen[] = [];
  const warnings: IngestWarning[] = [];

  for (const [i, upload] of uploads.entries()) {
    const id = upload.id ?? `screen-${i + 1}`;
    let meta: Metadata;
    try {
      meta = await sharp(upload.data).metadata();
    } catch {
      warnings.push({
        screenId: id,
        code: 'decode-failed',
        message: `${id} could not be decoded. Upload a PNG or JPEG.`,
        blocking: false,
      });
      continue;
    }

    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    const profile = await rowProfile(upload.data);
    const shortEdge = Math.min(width, height);

    const screen: AppScreen = {
      id,
      data: upload.data,
      width,
      height,
      kind: classify(profile),
      lowResolution: shortEdge < MIN_USEFUL_SHORT_EDGE,
      statusBarHeight: detectStatusBar(profile, height),
    };
    screens.push(screen);

    if (screen.lowResolution) {
      warnings.push({
        screenId: id,
        code: 'low-resolution',
        message: `${id} is ${width}x${height}. Below ${MIN_USEFUL_SHORT_EDGE}px on the short edge it will look soft once scaled into a ${SCREENSHOT_RULES.qualityFloorShortEdge}px frame.`,
        blocking: false,
      });
    }

    if (options.target) {
      const targetAspect = options.target.width / options.target.height;
      const aspect = width / height;
      // Compared against the canvas, not against a phone: a landscape screen in
      // a portrait frame is the mismatch worth flagging.
      if (Math.sign(aspect - 1) !== Math.sign(targetAspect - 1)) {
        warnings.push({
          screenId: id,
          code: 'aspect-mismatch',
          message: `${id} is ${aspect > 1 ? 'landscape' : 'portrait'} but the target is ${options.target.label}. It will be cropped to fit.`,
          blocking: false,
        });
      }
    }
  }

  if (screens.length < SCREENSHOT_RULES.minCount) {
    warnings.push({
      screenId: '',
      code: 'too-few',
      message: `Google Play requires at least ${SCREENSHOT_RULES.minCount} screenshots to publish a listing. Add ${SCREENSHOT_RULES.minCount - screens.length} more screen${SCREENSHOT_RULES.minCount - screens.length === 1 ? '' : 's'}.`,
      blocking: true,
    });
  }
  if (screens.length > 10) {
    warnings.push({
      screenId: '',
      code: 'too-many',
      message: `${screens.length} screens uploaded. Play shows at most ${SCREENSHOT_RULES.maxCount} per form factor, and 5-8 is the range that converts — we will use the strongest ${SCREENSHOT_RULES.maxCount}.`,
      blocking: false,
    });
  }

  const palette = await extractCombinedPalette(
    screens.map((s) => s.data),
    6,
  );

  return { screens, warnings, palette };
}

export function blockingWarnings(result: IngestResult): IngestWarning[] {
  return result.warnings.filter((w) => w.blocking);
}
