/**
 * Icon kit export.
 *
 * Writes the three asset families a real Android release needs — the Play
 * store icon, adaptive layers, and the legacy density set — plus the preflight
 * report, so the guarantee travels with the files.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { ICON_SPEC } from '../spec/play.js';
import type { FontRegistry } from '../text/font.js';
import type { IconDesign } from './generate.js';
import { renderAdaptiveLayers, renderDensitySet, renderStoreIcon } from './render.js';
import { type IconPreflightReport, formatIconReport, runIconPreflight } from './preflight.js';
import { type CompetitorRow, renderSearchRow } from './searchrow.js';

export interface IconKitManifest {
  app: string;
  generatedAt: string;
  design: { id: string; name: string; ground: string; motif: string; rationale: string };
  files: string[];
  preflight: { headline: string; passed: number; warned: number; failed: number; exportable: boolean };
  exportable: boolean;
  notes: string[];
}

export interface ExportIconKitOptions {
  outDir: string;
  appName: string;
  design: IconDesign;
  fonts: FontRegistry;
  /** Supplying these writes the abstracted search-row previews. */
  competitors?: CompetitorRow[];
}

export async function exportIconKit(options: ExportIconKitOptions): Promise<IconKitManifest> {
  const { outDir, design, fonts } = options;
  const files: string[] = [];
  const notes: string[] = [];

  const write = async (relative: string, data: Buffer | string): Promise<void> => {
    const full = path.join(outDir, relative);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data as Buffer);
    files.push(relative);
  };

  const report: IconPreflightReport = await runIconPreflight(design);

  await write('play/ic_launcher-512.png', await renderStoreIcon(design));

  const adaptive = await renderAdaptiveLayers(design);
  await write('adaptive/ic_launcher_foreground.png', adaptive.foreground);
  await write('adaptive/ic_launcher_background.png', adaptive.background);
  await write(
    'adaptive/ic_launcher.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`,
  );

  for (const density of await renderDensitySet(design)) {
    await write(`legacy/mipmap-${density.name}/ic_launcher.png`, density.data);
  }

  if (options.competitors?.length) {
    for (const surface of ['light', 'dark'] as const) {
      const row = await renderSearchRow({
        design,
        appName: options.appName,
        competitors: options.competitors,
        fonts,
        surface,
        // Exported previews always use abstracted competitors — we never write
        // a file containing someone else's artwork.
        competitorRendering: 'abstract',
      });
      await write(`preview/search-row-${surface}.png`, row.data);
    }
    notes.push(
      'Search-row previews show competitors as abstracted swatches — their measured ground and mark coverage, never their artwork.',
    );
  }

  await write('icon-preflight.txt', Buffer.from(formatIconReport(report), 'utf8'));
  await write('icon-preflight.json', Buffer.from(JSON.stringify(report, null, 2), 'utf8'));

  notes.push(
    `The 512 store icon is a full-bleed square — Play applies its own ${Math.round(ICON_SPEC.displayCornerRatio * 100)}% corner rounding. Do not round it yourself.`,
  );

  const manifest: IconKitManifest = {
    app: options.appName,
    generatedAt: new Date().toISOString(),
    design: {
      id: design.id,
      name: design.name,
      ground: design.ground,
      motif: design.motifId,
      rationale: design.rationale,
    },
    files,
    preflight: {
      headline: report.headline,
      passed: report.passed,
      warned: report.warned,
      failed: report.failed,
      exportable: report.exportable,
    },
    exportable: report.exportable,
    notes,
  };

  await write('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));
  return manifest;
}
