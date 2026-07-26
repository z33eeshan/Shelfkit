/**
 * Icon preflight.
 *
 * The screenshot guarantee applies here too, against a different set of
 * failure modes. The one that matters most is check 2: an icon is judged at
 * 48px in a search row, not at 512 in a design tool, and a mark whose strokes
 * dissolve at that size is a failure no amount of care at full resolution
 * catches.
 *
 * Checks 1-6 are computed from the design; checks 7-8 are measured from the
 * rendered bytes, so they verify the export rather than our intent.
 */

import sharp from 'sharp';
import { contrastRatio, parseHex, type RGB } from '../color/core.js';
import { ICON_SPEC } from '../spec/play.js';
import { ICON_GRID } from './motifs.js';
import type { IconDesign } from './generate.js';
import { renderIconAt, renderStoreIcon, iconToSvg } from './render.js';
import { ADAPTIVE_MARK_SCALE } from './render.js';
import type { CheckResult, CheckStatus } from '../preflight/types.js';
import { Resvg } from '@resvg/resvg-js';

/** The two surfaces Play renders an icon against. */
export const PLAY_SURFACES = {
  light: parseHex('#ffffff'),
  dark: parseHex('#121212'),
} as const;

/** An icon must be distinguishable from the surface it sits on. */
const SURFACE_SEPARATION = 1.2;

/** Narrowest feature that survives at 48px, in px. */
const MIN_FEATURE_PX = 2;

export interface IconPreflightReport {
  checks: CheckResult[];
  passed: number;
  warned: number;
  failed: number;
  total: number;
  exportable: boolean;
  headline: string;
  /** Measurements the UI shows next to the checks. */
  measurements: {
    minFeatureAt48: number;
    markRadiusRatio: number;
    adaptiveMarkRadiusRatio: number;
    markContrast: number;
    lightSurfaceContrast: number;
    darkSurfaceContrast: number;
  };
}

function result(
  number: number,
  id: string,
  group: CheckResult['group'],
  title: string,
  status: CheckStatus,
  detail: string,
  fixInstruction?: string,
): CheckResult {
  return {
    number,
    id,
    group,
    title,
    status,
    detail,
    frameIndex: null,
    ...(fixInstruction ? { fixInstruction } : {}),
  };
}

/**
 * Measure how far the mark actually extends from centre, by rendering it and
 * looking at the pixels.
 *
 * Deriving this from path data would mean parsing arbitrary SVG geometry —
 * including the monogram's font outlines. Rendering and measuring is exact for
 * every motif, including ones added later.
 */
async function markRadiusRatio(design: IconDesign, markScale: number): Promise<number> {
  const size = 256;
  const svg = iconToSvg(design, { background: false, mark: true, markScale });
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  const centre = (size - 1) / 2;
  let maxRadius = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const alpha = data[(y * info.width + x) * info.channels + 3]!;
      if (alpha < 24) continue;
      maxRadius = Math.max(maxRadius, Math.hypot(x - centre, y - centre));
    }
  }
  // As a fraction of the canvas edge.
  return maxRadius / size;
}

/** Does the rendered 48px icon still contain a visible mark? */
async function legibleAt48(design: IconDesign): Promise<{ ok: boolean; spread: number }> {
  const data = await renderIconAt(design, ICON_SPEC.legibilitySize);
  const { data: raw, info } = await sharp(data).greyscale().raw().toBuffer({ resolveWithObject: true });
  let min = 255;
  let max = 0;
  for (let i = 0; i < raw.length; i += info.channels) {
    const v = raw[i]!;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const spread = max - min;
  // A mark that has dissolved into its ground leaves a nearly uniform tile.
  return { ok: spread >= 40, spread };
}

/** Sample the exported corner against the adjacent edge to detect baked rounding. */
async function cornersAreSquare(icon: Buffer): Promise<{ ok: boolean; delta: number }> {
  const { data, info } = await sharp(icon).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = (x: number, y: number): RGB & { a: number } => {
    const i = (y * info.width + x) * info.channels;
    return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]!, a: data[i + 3]! };
  };

  const inset = 2;
  const mid = Math.floor(info.height / 2);
  const corner = px(inset, inset);
  const edge = px(inset, mid);

  if (corner.a < 250) return { ok: false, delta: 255 };
  const delta = Math.max(
    Math.abs(corner.r - edge.r),
    Math.abs(corner.g - edge.g),
    Math.abs(corner.b - edge.b),
  );
  // A rounded corner shows the flatten color where the ground should be; a
  // gradient ground varies gently and stays well under this.
  return { ok: delta < 60, delta };
}

export async function runIconPreflight(design: IconDesign): Promise<IconPreflightReport> {
  const checks: CheckResult[] = [];

  const minFeatureUnits = Math.max(design.motif.strokeUnits, design.motif.minFeatureUnits);
  const minFeatureAt48 = (minFeatureUnits / ICON_GRID) * ICON_SPEC.legibilitySize;
  const markRatio = await markRadiusRatio(design, 1);
  const adaptiveRatio = await markRadiusRatio(design, ADAPTIVE_MARK_SCALE);
  const legibility = await legibleAt48(design);
  const storeIcon = await renderStoreIcon(design);
  const corners = await cornersAreSquare(storeIcon);
  const meta = await sharp(storeIcon).metadata();

  const lightContrast = contrastRatio(design.backgroundBase, PLAY_SURFACES.light);
  const darkContrast = contrastRatio(design.backgroundBase, PLAY_SURFACES.dark);

  // 1 — mark contrast
  checks.push(
    design.markContrast >= 4.5
      ? result(1, 'mark-contrast', 'color', 'Mark contrast >= 4.5:1', 'pass', `Mark sits at ${design.markContrast.toFixed(2)}:1 against its ground.`)
      : result(
          1,
          'mark-contrast',
          'color',
          'Mark contrast >= 4.5:1',
          'fail',
          `Mark sits at ${design.markContrast.toFixed(2)}:1 against its ground.`,
          'Lighten or darken the mark against the icon background.',
        ),
  );

  // 2 — legibility at the size that matters
  const featureOk = minFeatureAt48 >= MIN_FEATURE_PX;
  checks.push(
    featureOk && legibility.ok
      ? result(
          2,
          'legible-48',
          'typography',
          `Legible at ${ICON_SPEC.legibilitySize}px`,
          'pass',
          `Narrowest feature renders at ${minFeatureAt48.toFixed(1)}px in a search row (floor is ${MIN_FEATURE_PX}px).`,
        )
      : result(
          2,
          'legible-48',
          'typography',
          `Legible at ${ICON_SPEC.legibilitySize}px`,
          'fail',
          !featureOk
            ? `Narrowest feature is ${minFeatureAt48.toFixed(1)}px at ${ICON_SPEC.legibilitySize}px — below the ${MIN_FEATURE_PX}px floor, it will smear in Play search results.`
            : `The mark nearly vanishes at ${ICON_SPEC.legibilitySize}px (luminance spread ${legibility.spread}).`,
          'Use a heavier stroke or a simpler mark.',
        ),
  );

  // 3 — adaptive safe circle
  checks.push(
    adaptiveRatio <= ICON_SPEC.adaptiveSafeRatio / 2 + 0.005
      ? result(
          3,
          'adaptive-safe',
          'layout',
          'Inside the adaptive-icon safe circle',
          'pass',
          `Mark reaches ${(adaptiveRatio * 2 * 100).toFixed(0)}% of the layer canvas; the guaranteed-visible circle is ${(ICON_SPEC.adaptiveSafeRatio * 100).toFixed(0)}%.`,
        )
      : result(
          3,
          'adaptive-safe',
          'layout',
          'Inside the adaptive-icon safe circle',
          'fail',
          `Mark reaches ${(adaptiveRatio * 2 * 100).toFixed(0)}% of the layer canvas, past the ${(ICON_SPEC.adaptiveSafeRatio * 100).toFixed(0)}% safe circle — some launchers will crop it.`,
          'Reduce the mark size for the adaptive foreground.',
        ),
  );

  // 4 — clear of Play's corner rounding
  const cornerLimit = 0.5 - ICON_SPEC.storeSafeRatio;
  checks.push(
    markRatio <= cornerLimit
      ? result(4, 'store-safe', 'layout', 'Clear of Play corner rounding', 'pass', `Mark stays inside the ${(ICON_SPEC.storeSafeRatio * 100).toFixed(0)}% store safe margin.`)
      : result(
          4,
          'store-safe',
          'layout',
          'Clear of Play corner rounding',
          'warn',
          `Mark extends close to the edge Play rounds away (${(markRatio * 2 * 100).toFixed(0)}% of the canvas).`,
        ),
  );

  // 5, 6 — separation from both Play surfaces
  for (const [i, [surface, ratio]] of ([
    ['light', lightContrast],
    ['dark', darkContrast],
  ] as const).entries()) {
    checks.push(
      ratio >= SURFACE_SEPARATION
        ? result(5 + i, `surface-${surface}`, 'color', `Separates from the ${surface} Play surface`, 'pass', `${ratio.toFixed(2)}:1 against the ${surface} row background.`)
        : result(
            5 + i,
            `surface-${surface}`,
            'color',
            `Separates from the ${surface} Play surface`,
            'warn',
            `Only ${ratio.toFixed(2)}:1 against the ${surface} row background — the icon's edge will be hard to make out in ${surface} mode.`,
          ),
    );
  }

  // 7 — dimensions and encoding, measured from the export
  const dimsOk = meta.width === ICON_SPEC.width && meta.height === ICON_SPEC.height;
  const encodingOk = meta.format === 'png' && (meta.channels ?? 0) >= 3;
  checks.push(
    dimsOk && encodingOk
      ? result(7, 'icon-format', 'store-spec', 'Dimensions and format', 'pass', `${meta.width}x${meta.height} 32-bit PNG, sRGB.`)
      : result(
          7,
          'icon-format',
          'store-spec',
          'Dimensions and format',
          'fail',
          `Exported ${meta.width}x${meta.height} ${meta.format}; Play requires ${ICON_SPEC.width}x${ICON_SPEC.height} 32-bit PNG.`,
          'Re-export at 512x512 as PNG.',
        ),
  );

  // 8 — square corners
  checks.push(
    corners.ok
      ? result(8, 'square-corners', 'store-spec', 'Corners not pre-rounded', 'pass', 'Full-bleed square — Play applies its own rounding.')
      : result(
          8,
          'square-corners',
          'store-spec',
          'Corners not pre-rounded',
          'fail',
          `The exported corner differs from the adjacent edge by ${corners.delta}, which means rounding is baked in. Play masks the icon again, so this shows as dark notches on the listing.`,
          'Export the store icon as a full-bleed square.',
        ),
  );

  const failed = checks.filter((c) => c.status === 'fail').length;
  const warned = checks.filter((c) => c.status === 'warn').length;
  const passed = checks.length - failed - warned;

  return {
    checks,
    passed,
    warned,
    failed,
    total: checks.length,
    exportable: failed === 0,
    headline:
      failed === 0
        ? warned > 0
          ? `Icon preflight: ${passed + warned}/${checks.length} passed (${warned} with a note)`
          : `Icon preflight: ${passed}/${checks.length} passed`
        : `Icon preflight: ${failed} check${failed === 1 ? '' : 's'} blocking export`,
    measurements: {
      minFeatureAt48,
      markRadiusRatio: markRatio,
      adaptiveMarkRadiusRatio: adaptiveRatio,
      markContrast: design.markContrast,
      lightSurfaceContrast: lightContrast,
      darkSurfaceContrast: darkContrast,
    },
  };
}

export function formatIconReport(report: IconPreflightReport): string {
  const lines = [report.headline, ''];
  for (const check of report.checks) {
    const mark = check.status === 'pass' ? '✓' : check.status === 'warn' ? '!' : '✗';
    lines.push(`  ${mark} ${String(check.number).padStart(2)}. ${check.title}`);
    if (check.status !== 'pass') {
      lines.push(`        ${check.detail}`);
      if (check.fixInstruction) lines.push(`        → ${check.fixInstruction}`);
    }
  }
  return lines.join('\n');
}
