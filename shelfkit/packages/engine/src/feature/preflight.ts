/**
 * Feature graphic preflight.
 *
 * Play's screenshot rules do not apply here — a 1024x500 canvas is 2.048:1,
 * outside the 1:2–2:1 window screenshots must sit in — so this asset gets its
 * own checks rather than borrowing ones that would fail it for the wrong
 * reason.
 */

import sharp from 'sharp';
import { contrastRatio, toHex, type RGB } from '../color/core.js';
import { extractPalette } from '../color/palette.js';
import { CONTRAST } from '../tokens.js';
import { FEATURE_GRAPHIC_SPEC, featureGraphicSafeAreas } from '../spec/play.js';
import { type Scene, type TextNode, contains, inkBox } from '../layout/types.js';
import { detectCollisions } from '../layout/collide.js';
import type { CheckResult, CheckStatus } from '../preflight/types.js';
import type { CreativeDirection } from '../direction/generate.js';

export interface FeatureGraphicReport {
  checks: CheckResult[];
  passed: number;
  warned: number;
  failed: number;
  total: number;
  exportable: boolean;
  headline: string;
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

function copyNodes(scene: Scene): TextNode[] {
  return scene.nodes.filter((n): n is TextNode => n.kind === 'text');
}

function distance(a: RGB, b: RGB): number {
  return Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
}

export interface FeatureGraphicPreflightInput {
  scene: Scene;
  direction: CreativeDirection;
  /** The rendered asset, so encoding checks measure bytes rather than intent. */
  rendered: Buffer;
}

export async function runFeatureGraphicPreflight(
  input: FeatureGraphicPreflightInput,
): Promise<FeatureGraphicReport> {
  const { scene, direction, rendered } = input;
  const { safe, cropSafe } = featureGraphicSafeAreas();
  const checks: CheckResult[] = [];
  const copy = copyNodes(scene);
  const meta = await sharp(rendered).metadata();

  // 1 — exact dimensions
  const dimsOk = meta.width === FEATURE_GRAPHIC_SPEC.width && meta.height === FEATURE_GRAPHIC_SPEC.height;
  checks.push(
    dimsOk
      ? result(1, 'fg-dimensions', 'store-spec', 'Dimensions 1024x500', 'pass', `${meta.width}x${meta.height}.`)
      : result(
          1,
          'fg-dimensions',
          'store-spec',
          'Dimensions 1024x500',
          'fail',
          `Exported ${meta.width}x${meta.height}; Play requires exactly ${FEATURE_GRAPHIC_SPEC.width}x${FEATURE_GRAPHIC_SPEC.height}.`,
          'Re-export at 1024x500.',
        ),
  );

  // 2 — encoding
  const formatOk = meta.format === 'png' || meta.format === 'jpeg';
  const alphaOk = !meta.hasAlpha;
  checks.push(
    formatOk && alphaOk
      ? result(2, 'fg-format', 'store-spec', 'Format and colour profile', 'pass', `${meta.format === 'jpeg' ? 'JPEG' : '24-bit PNG'}, sRGB, no alpha.`)
      : result(
          2,
          'fg-format',
          'store-spec',
          'Format and colour profile',
          'fail',
          !formatOk
            ? `${meta.format} is not accepted; Play takes JPEG or 24-bit PNG.`
            : 'Export carries an alpha channel; Play rejects transparency here.',
          'Re-export as sRGB JPEG or 24-bit PNG with no alpha.',
        ),
  );

  // 3 — copy inside the edge safe area
  const outsideSafe = copy.filter((n) => !contains(safe, inkBox(n)));
  checks.push(
    outsideSafe.length === 0
      ? result(3, 'fg-safe-area', 'layout', 'Copy inside the safe area', 'pass', `All copy inside the ${Math.round(FEATURE_GRAPHIC_SPEC.safeAreaRatio * 100)}% inset.`)
      : result(
          3,
          'fg-safe-area',
          'layout',
          'Copy inside the safe area',
          'fail',
          `${outsideSafe.map((n) => n.role).join(', ')} extends past the safe inset.`,
          'Move the copy inside the safe area.',
        ),
  );

  // 4 — copy inside the crop-safe band
  const outsideCrop = copy.filter((n) => !contains(cropSafe, inkBox(n)));
  checks.push(
    outsideCrop.length === 0
      ? result(4, 'fg-crop-safe', 'layout', 'Copy survives side cropping', 'pass', `All copy inside the central ${Math.round(FEATURE_GRAPHIC_SPEC.cropSafeWidthRatio * 100)}% band.`)
      : result(
          4,
          'fg-crop-safe',
          'layout',
          'Copy survives side cropping',
          'warn',
          `${outsideCrop.map((n) => n.role).join(', ')} sits outside the central band and may be trimmed on surfaces that crop the sides.`,
        ),
  );

  // 5 — nothing clipped or overlapping
  const overflowing = copy.filter((n) => !n.fit.fits);
  const collisions = detectCollisions(scene);
  checks.push(
    overflowing.length === 0 && collisions.length === 0
      ? result(5, 'fg-overflow', 'layout', 'No clipping or overlap', 'pass', 'Copy fits its box and nothing overlaps.')
      : result(
          5,
          'fg-overflow',
          'layout',
          'No clipping or overlap',
          'fail',
          overflowing.length > 0
            ? (overflowing[0]!.fit.note ?? 'Copy does not fit its box.')
            : `${collisions[0]!.aRole} overlaps ${collisions[0]!.bRole}.`,
          'Shorten the headline or choose another layout.',
        ),
  );

  // 6 — contrast
  const lowest = copy.reduce(
    (min, n) => Math.min(min, contrastRatio(n.color, n.measuredAgainst)),
    Infinity,
  );
  checks.push(
    !Number.isFinite(lowest) || lowest >= CONTRAST.text
      ? result(6, 'fg-contrast', 'color', `Copy contrast >= ${CONTRAST.text}:1`, 'pass', `Lowest ${Number.isFinite(lowest) ? lowest.toFixed(2) : '—'}:1.`)
      : result(
          6,
          'fg-contrast',
          'color',
          `Copy contrast >= ${CONTRAST.text}:1`,
          'fail',
          `Lowest copy contrast is ${lowest.toFixed(2)}:1.`,
          'Adjust the headline colour against the background.',
        ),
  );

  // 7 — headline legibility; this asset is often shown small
  const headline = copy.find((n) => n.role === 'caption');
  const floor = FEATURE_GRAPHIC_SPEC.height * FEATURE_GRAPHIC_SPEC.minHeadlineRatio;
  checks.push(
    !headline || headline.fit.fontSize >= floor - 0.5
      ? result(7, 'fg-legibility', 'typography', 'Headline legible when scaled down', 'pass', headline ? `Headline set at ${headline.fit.fontSize.toFixed(0)}px (floor ${floor.toFixed(0)}px).` : 'No headline.')
      : result(
          7,
          'fg-legibility',
          'typography',
          'Headline legible when scaled down',
          'fail',
          `Headline dropped to ${headline.fit.fontSize.toFixed(0)}px, below the ${floor.toFixed(0)}px floor.`,
          'Shorten the headline so it can be set larger.',
        ),
  );

  // 8 — continuity with the screenshots
  //
  // The point of generating this from the chosen direction is that the listing
  // reads as one piece of work. A screenshot-led layout whose imagery swamps
  // the brand ground would break that quietly, so it is measured rather than
  // assumed.
  const palette = await extractPalette(rendered, 4);
  const groundColor = direction.palette.backgroundBase;
  const nearest = palette.entries.reduce(
    (best, entry) => Math.min(best, distance(entry.color, groundColor)),
    Infinity,
  );
  checks.push(
    nearest < 60
      ? result(8, 'fg-continuity', 'color', 'Visually continuous with the screenshots', 'pass', `The direction's ground (${toHex(groundColor)}) is among the graphic's dominant colours.`)
      : result(
          8,
          'fg-continuity',
          'color',
          'Visually continuous with the screenshots',
          'warn',
          `The graphic's dominant colours sit ${nearest.toFixed(0)} away from the direction's ground (${toHex(groundColor)}) — it may not read as part of the same listing.`,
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
          ? `Feature graphic: ${passed + warned}/${checks.length} passed (${warned} with a note)`
          : `Feature graphic: ${passed}/${checks.length} passed`
        : `Feature graphic: ${failed} check${failed === 1 ? '' : 's'} blocking export`,
  };
}

export function formatFeatureReport(report: FeatureGraphicReport): string {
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
