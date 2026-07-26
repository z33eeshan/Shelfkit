/**
 * Export (F12 and the v1 store kit).
 *
 * The download is never the paywall — so this module has no notion of a plan,
 * a watermark, or an entitlement. It writes real, store-valid files, and it
 * writes the preflight report next to them so the guarantee travels with the
 * assets rather than living only in the UI that produced them.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import type { Brief } from '../brief.js';
import type { AppScreen } from '../brief.js';
import {
  APPLE_PPO,
  DEFAULT_KIT_DEVICES,
  DEVICE_CLASSES,
  PLAY_EXPERIMENTS,
  type DeviceClassId,
  type ScreenshotFormat,
} from '../spec/play.js';
import type { FontRegistry } from '../text/font.js';
import type { CreativeDirection } from '../direction/generate.js';
import type { CaptionProvider } from '../copy/captions.js';
import { buildSet } from '../pipeline.js';
import { renderScenes } from '../render/raster.js';
import { formatReport } from '../preflight/run.js';
import type { Variant } from '../variants/matrix.js';
import type { FeatureLayout } from '../feature/compose.js';
import { type FeatureGraphicManifest, exportFeatureGraphics } from '../feature/export.js';

export interface ExportedFrame {
  file: string;
  frameIndex: number;
  role: string;
  caption: string;
  width: number;
  height: number;
  bytes: number;
}

export interface ExportedDevice {
  deviceClassId: DeviceClassId;
  label: string;
  directory: string;
  frames: ExportedFrame[];
  preflight: { headline: string; passed: number; warned: number; failed: number; exportable: boolean };
}

export interface KitManifest {
  app: string;
  generatedAt: string;
  direction: { id: string; name: string; stance: string; rationale: string };
  devices: ExportedDevice[];
  /** Present when the kit included a feature graphic. */
  featureGraphic?: FeatureGraphicManifest;
  notes: string[];
  /** True only when every device set cleared preflight. */
  exportable: boolean;
}

export interface ExportKitOptions {
  outDir: string;
  brief: Brief;
  screens: AppScreen[];
  direction: CreativeDirection;
  fonts: FontRegistry;
  devices?: DeviceClassId[];
  format?: ScreenshotFormat;
  captionProvider?: CaptionProvider;
  maxFrames?: number;
  captionOverrides?: Record<number, string>;
  /**
   * Include the feature graphic (F10). Built from the same direction, so the
   * graphic and the screenshots read as one piece of work — which is the whole
   * reason to generate the kit in one place rather than across two tools.
   */
  featureGraphic?: {
    layouts?: FeatureLayout[];
    /** A rendered icon, needed by the logo-led layout. */
    icon?: Buffer;
  };
}

function frameFileName(index: number, role: string, extension: string): string {
  return `${String(index).padStart(2, '0')}_${role}.${extension}`;
}

export async function exportStoreKit(options: ExportKitOptions): Promise<KitManifest> {
  const devices = options.devices ?? DEFAULT_KIT_DEVICES;
  const format = options.format ?? 'png24';
  const exported: ExportedDevice[] = [];
  const notes: string[] = [];

  for (const deviceId of devices) {
    const device = DEVICE_CLASSES[deviceId];
    const built = await buildSet({
      brief: options.brief,
      screens: options.screens,
      direction: options.direction,
      device,
      fonts: options.fonts,
      captionProvider: options.captionProvider,
      maxFrames: options.maxFrames,
      captionOverrides: options.captionOverrides,
    });
    notes.push(...built.notes);

    const directory = path.join(options.outDir, deviceId);
    await fs.mkdir(directory, { recursive: true });

    const rasters = await renderScenes(built.scenes, options.fonts, { format });
    const frames: ExportedFrame[] = [];

    for (const [i, raster] of rasters.entries()) {
      const output = built.frames[i]!;
      const file = frameFileName(output.frame.index, output.frame.role, raster.extension);
      await fs.writeFile(path.join(directory, file), raster.data);
      frames.push({
        file,
        frameIndex: output.frame.index,
        role: output.frame.role,
        caption: output.caption.text,
        width: raster.width,
        height: raster.height,
        bytes: raster.data.byteLength,
      });
    }

    await fs.writeFile(path.join(directory, 'preflight.txt'), formatReport(built.preflight), 'utf8');
    await fs.writeFile(
      path.join(directory, 'preflight.json'),
      JSON.stringify(built.preflight, null, 2),
      'utf8',
    );

    exported.push({
      deviceClassId: deviceId,
      label: device.label,
      directory: path.relative(options.outDir, directory) || '.',
      frames,
      preflight: {
        headline: built.preflight.headline,
        passed: built.preflight.passed,
        warned: built.preflight.warned,
        failed: built.preflight.failed,
        exportable: built.preflight.exportable,
      },
    });
  }

  let featureGraphic: FeatureGraphicManifest | undefined;
  if (options.featureGraphic) {
    featureGraphic = await exportFeatureGraphics({
      outDir: path.join(options.outDir, 'feature-graphic'),
      brief: options.brief,
      direction: options.direction,
      fonts: options.fonts,
      screen: options.screens[0],
      icon: options.featureGraphic.icon,
      layouts: options.featureGraphic.layouts,
      format: format === 'jpeg' ? 'jpeg' : 'png24',
    });
    notes.push(...featureGraphic.notes);
  }

  const manifest: KitManifest = {
    app: options.brief.appName,
    generatedAt: new Date().toISOString(),
    direction: {
      id: options.direction.id,
      name: options.direction.name,
      stance: options.direction.stance,
      rationale: options.direction.rationale,
    },
    devices: exported,
    ...(featureGraphic ? { featureGraphic } : {}),
    notes: [...new Set(notes)],
    exportable: exported.every((d) => d.preflight.exportable),
  };

  await fs.mkdir(options.outDir, { recursive: true });
  await fs.writeFile(
    path.join(options.outDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8',
  );
  return manifest;
}

export interface ExperimentPackOptions extends Omit<ExportKitOptions, 'direction'> {
  variants: Variant[];
  /** Existing listing assets, if the user supplied them. Copied into control/. */
  currentListing?: { name: string; data: Buffer }[];
}

export interface ExperimentPackManifest {
  app: string;
  generatedAt: string;
  variants: { id: string; name: string; axis: string | null; change: string; directory: string; exportable: boolean }[];
  hypothesisSheet: string;
  runOrder: string[];
}

/**
 * Export variants as a structured pack.
 *
 * This is the retention mechanism: a user who runs a test comes back with a
 * result, and a user with a result comes back to iterate. The folder names and
 * the run order are the parts that make that loop actually happen — a pack you
 * cannot read three weeks later is a pack whose results never get used.
 */
export async function exportExperimentPack(
  options: ExperimentPackOptions,
): Promise<ExperimentPackManifest> {
  await fs.mkdir(options.outDir, { recursive: true });

  const entries: ExperimentPackManifest['variants'] = [];

  for (const variant of options.variants) {
    const directory = variant.isControl ? 'control' : variant.name;
    const manifest = await exportStoreKit({
      ...options,
      outDir: path.join(options.outDir, directory),
      direction: variant.direction,
    });
    entries.push({
      id: variant.id,
      name: variant.name,
      axis: variant.axis,
      change: variant.change,
      directory,
      exportable: manifest.exportable,
    });
  }

  if (options.currentListing?.length) {
    const dir = path.join(options.outDir, 'control', 'current-listing');
    await fs.mkdir(dir, { recursive: true });
    for (const asset of options.currentListing) {
      await fs.writeFile(path.join(dir, asset.name), asset.data);
    }
  }

  const runOrder = planRunOrder(options.variants);
  const sheet = hypothesisSheet(options.brief, options.variants, runOrder);
  const sheetName = 'hypothesis-sheet.md';
  await fs.writeFile(path.join(options.outDir, sheetName), sheet, 'utf8');

  const manifest: ExperimentPackManifest = {
    app: options.brief.appName,
    generatedAt: new Date().toISOString(),
    variants: entries,
    hypothesisSheet: sheetName,
    runOrder,
  };
  await fs.writeFile(
    path.join(options.outDir, 'experiment-pack.json'),
    JSON.stringify(manifest, null, 2),
    'utf8',
  );
  return manifest;
}

/**
 * Order the variants for running.
 *
 * Play allows only one default-graphics experiment at a time, so the order is
 * not a nicety — it decides what gets learned this month and what waits. Single
 * -axis tests go first, biggest visual change first, because that is the one
 * most likely to produce a readable difference.
 */
function planRunOrder(variants: Variant[]): string[] {
  const weight: Record<string, number> = {
    background: 5,
    'frame-one-subject': 4,
    'device-treatment': 3,
    'caption-framing': 2,
    'text-position': 1,
    density: 1,
  };
  return variants
    .filter((v) => !v.isControl && !v.factorial)
    .sort((a, b) => (weight[b.axis ?? ''] ?? 0) - (weight[a.axis ?? ''] ?? 0))
    .map((v) => v.name);
}

function hypothesisSheet(brief: Brief, variants: Variant[], runOrder: string[]): string {
  const lines: string[] = [
    `# ${brief.appName} — store listing experiment`,
    '',
    `Generated ${new Date().toISOString().slice(0, 10)} by ShelfKit.`,
    '',
    '## How to run this',
    '',
    `Google Play allows **${PLAY_EXPERIMENTS.maxConcurrentDefaultGraphics} default-graphics experiment at a time** and up to ${PLAY_EXPERIMENTS.maxConcurrentLocalized} localised experiments concurrently. Run them in the order below — it puts the biggest visual change first, so you learn the most from the slot you have.`,
    '',
    `Give each test at least ${PLAY_EXPERIMENTS.recommendedMinRuntimeDays} days. Stopping at the first sign of a lead is how a listing gets worse on the strength of noise.`,
    '',
    `If you also run this on the App Store: Product Page Optimization allows ${APPLE_PPO.maxTreatments} treatments against the default for up to ${APPLE_PPO.maxDurationDays} days, one variable at a time, and wants roughly ${APPLE_PPO.recommendedViewsPerVariant.toLocaleString()} views per variant over ${APPLE_PPO.recommendedRuntimeDays[0]}-${APPLE_PPO.recommendedRuntimeDays[1]} days.`,
    '',
    '## Run order',
    '',
    ...runOrder.map((name, i) => `${i + 1}. \`${name}\``),
    '',
    '## Variants',
    '',
  ];

  for (const variant of variants) {
    lines.push(`### ${variant.name}`);
    lines.push('');
    lines.push(`- **Folder:** \`${variant.isControl ? 'control' : variant.name}/\``);
    lines.push(`- **Axis:** ${variant.axis ?? 'control'}`);
    lines.push(`- **What changed:** ${variant.change}`);
    lines.push(`- **Hypothesis:** ${variant.hypothesis}`);
    lines.push(
      `- **What to measure:** store listing conversion rate (installs ÷ store listing visitors) against the control.`,
    );
    if (variant.factorial) {
      lines.push(
        `- **Caution:** this variant moves two axes at once. Use it to find a direction, not to attribute a result.`,
      );
    }
    lines.push('');
  }

  lines.push('## Reading the result');
  lines.push('');
  lines.push(
    'Play reports a confidence interval, not a winner. If the interval crosses zero, the test did not conclude — extend it or accept that the change did not matter. A variant that loses is still a result: it tells you the axis matters, in the other direction.',
  );
  lines.push('');
  return lines.join('\n');
}
