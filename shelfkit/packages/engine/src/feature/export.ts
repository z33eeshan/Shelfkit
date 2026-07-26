/**
 * Feature graphic build and export.
 *
 * Generates all three layouts by default so the user picks from real options
 * rather than accepting the first thing that rendered.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import type { AppScreen, Brief } from '../brief.js';
import type { CreativeDirection } from '../direction/generate.js';
import type { FontRegistry } from '../text/font.js';
import type { FeatureGraphicFormat } from '../spec/play.js';
import { FEATURE_GRAPHIC_SPEC } from '../spec/play.js';
import { rasterizeSvg } from '../render/raster.js';
import { sceneToSvg } from '../render/svg.js';
import {
  type ComposedFeatureGraphic,
  FEATURE_LAYOUTS,
  type FeatureLayout,
  composeFeatureGraphic,
} from './compose.js';
import {
  type FeatureGraphicReport,
  formatFeatureReport,
  runFeatureGraphicPreflight,
} from './preflight.js';

export interface BuiltFeatureGraphic {
  layout: FeatureLayout;
  /** The layout actually composed, which may differ if assets were missing. */
  composed: ComposedFeatureGraphic;
  data: Buffer;
  report: FeatureGraphicReport;
  notes: string[];
}

export interface BuildFeatureGraphicOptions {
  brief: Brief;
  direction: CreativeDirection;
  fonts: FontRegistry;
  layout: FeatureLayout;
  screen?: AppScreen;
  icon?: Buffer;
  format?: FeatureGraphicFormat;
}

export async function buildFeatureGraphic(
  options: BuildFeatureGraphicOptions,
): Promise<BuiltFeatureGraphic> {
  const composed = composeFeatureGraphic(options);
  const svg = await sceneToSvg(composed.scene, options.fonts);
  const raster = await rasterizeSvg(svg, FEATURE_GRAPHIC_SPEC.width, {
    format: options.format ?? 'png24',
  });
  const report = await runFeatureGraphicPreflight({
    scene: composed.scene,
    direction: options.direction,
    rendered: raster.data,
  });

  return {
    layout: options.layout,
    composed,
    data: raster.data,
    report,
    notes: composed.notes,
  };
}

export interface FeatureGraphicManifest {
  app: string;
  generatedAt: string;
  direction: { id: string; name: string };
  options: {
    layout: FeatureLayout;
    composedAs: FeatureLayout;
    file: string;
    headline: string;
    exportable: boolean;
  }[];
  /** The layout we would pick, and why. */
  recommended: { layout: FeatureLayout; reason: string } | null;
  notes: string[];
}

export interface ExportFeatureGraphicsOptions extends Omit<BuildFeatureGraphicOptions, 'layout'> {
  outDir: string;
  layouts?: FeatureLayout[];
}

/**
 * Recommend a layout.
 *
 * Screenshot-led first when it is available and clean: the feature graphic
 * sits directly above the screenshots, and showing the product beats
 * describing it. Logo-led is the fallback only when there is a real icon,
 * since a logo-led graphic with no logo is just a headline.
 */
function recommend(built: BuiltFeatureGraphic[]): FeatureGraphicManifest['recommended'] {
  const usable = built.filter((b) => b.report.exportable && b.composed.layout === b.layout);
  if (usable.length === 0) return null;

  const order: FeatureLayout[] = ['screenshot-led', 'benefit-led', 'logo-led'];
  const reasons: Record<FeatureLayout, string> = {
    'screenshot-led': 'Shows the product itself directly above the screenshots it introduces.',
    'benefit-led': 'Leads with the claim, which suits an app whose value is not obvious from a screen.',
    'logo-led': 'Leads with the mark — best once the brand is one people already recognise.',
  };
  for (const layout of order) {
    const match = usable.find((b) => b.layout === layout);
    if (match) return { layout, reason: reasons[layout] };
  }
  return null;
}

export async function exportFeatureGraphics(
  options: ExportFeatureGraphicsOptions,
): Promise<FeatureGraphicManifest> {
  const layouts = options.layouts ?? FEATURE_LAYOUTS;
  const format = options.format ?? 'png24';
  const extension = format === 'jpeg' ? 'jpg' : 'png';

  await fs.mkdir(options.outDir, { recursive: true });

  const built: BuiltFeatureGraphic[] = [];
  const notes: string[] = [];

  for (const layout of layouts) {
    const graphic = await buildFeatureGraphic({ ...options, layout });
    built.push(graphic);
    notes.push(...graphic.notes);

    const file = `feature-graphic_${layout}.${extension}`;
    await fs.writeFile(path.join(options.outDir, file), graphic.data);
    await fs.writeFile(
      path.join(options.outDir, `feature-graphic_${layout}.preflight.txt`),
      formatFeatureReport(graphic.report),
      'utf8',
    );
  }

  const manifest: FeatureGraphicManifest = {
    app: options.brief.appName,
    generatedAt: new Date().toISOString(),
    direction: { id: options.direction.id, name: options.direction.name },
    options: built.map((b) => ({
      layout: b.layout,
      composedAs: b.composed.layout,
      file: `feature-graphic_${b.layout}.${extension}`,
      headline: b.report.headline,
      exportable: b.report.exportable,
    })),
    recommended: recommend(built),
    notes: [...new Set(notes)],
  };

  await fs.writeFile(
    path.join(options.outDir, 'feature-graphic.json'),
    JSON.stringify(manifest, null, 2),
    'utf8',
  );
  return manifest;
}
