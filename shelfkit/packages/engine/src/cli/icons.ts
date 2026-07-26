/**
 * Icon Studio demo: competitor icons → icon Category Map → 8 designs →
 * preflight → search-row preview → exported icon kit.
 *
 * Run with:  npm run demo:icons
 */

import path from 'node:path';
import sharp from 'sharp';
import { withBriefDefaults } from '../brief.js';
import { ingestScreens } from '../ingest.js';
import { saturatedIconCategory, syntheticScreenSet } from '../fixtures.js';
import { defaultRegistry } from '../text/font.js';
import { buildIconCategoryMap, describeIcon } from '../icon/analyze.js';
import { generateIconDesigns } from '../icon/generate.js';
import { runIconPreflight, formatIconReport } from '../icon/preflight.js';
import { renderIconPreview } from '../icon/render.js';
import { renderSearchRow } from '../icon/searchrow.js';
import { exportIconKit } from '../icon/export.js';

const outDir = process.argv[2] ?? path.resolve('out/icons');

function heading(text: string): void {
  console.log(`\n${text}\n${'─'.repeat(text.length)}`);
}

async function main(): Promise<void> {
  const fonts = defaultRegistry();
  const brief = withBriefDefaults({
    appName: 'Ledgerly',
    category: 'finance',
    valueProp: 'Know what you owe before it is due',
    audience: 'solo accountants',
    tone: 'precise',
  });

  const ingested = await ingestScreens(
    (await syntheticScreenSet()).map((data, i) => ({ id: `screen-${i + 1}`, data })),
  );

  heading('1 · Competitor icons');
  const competitors = await saturatedIconCategory();
  const iconMap = await buildIconCategoryMap(competitors.map((c) => c.icon));
  competitors.forEach((c, i) => {
    console.log(`  ${c.name.padEnd(14)} ${describeIcon(iconMap.icons[i]!)}`);
  });
  console.log(`\n  palette: ${iconMap.paletteStrip.map((p) => p.hex).join(' ')}`);
  console.log(`  saturation ${(iconMap.saturationScore * 100).toFixed(0)}% · confidence ${(iconMap.differentiation.confidence * 100).toFixed(0)}%`);
  console.log(`  ${iconMap.differentiation.rationale}`);
  console.log(`  ${iconMap.provenanceNote}`);

  heading('2 · Eight icon directions');
  const designs = generateIconDesigns({
    brief,
    brandPalette: ingested.palette,
    fonts,
    iconMap,
  });

  const tiles: Buffer[] = [];
  let blocking = 0;
  for (const design of designs) {
    const report = await runIconPreflight(design);
    if (!report.exportable) blocking++;
    console.log(`  ${design.name.padEnd(22)} ${report.headline}`);
    console.log(`      min feature at 48px: ${report.measurements.minFeatureAt48.toFixed(1)}px · mark ${report.measurements.markContrast.toFixed(1)}:1 · light ${report.measurements.lightSurfaceContrast.toFixed(2)}:1 · dark ${report.measurements.darkSurfaceContrast.toFixed(2)}:1`);
    if (!report.exportable) console.log(formatIconReport(report));
    tiles.push(await sharp(await renderIconPreview(design, 180)).flatten({ background: '#f2f3f5' }).toBuffer());
  }

  const cols = 4;
  const rows = Math.ceil(tiles.length / cols);
  const gap = 20;
  await sharp({
    create: {
      width: cols * 180 + (cols + 1) * gap,
      height: rows * 180 + (rows + 1) * gap,
      channels: 3,
      background: '#f2f3f5',
    },
  })
    .composite(
      tiles.map((input, i) => ({
        input,
        left: gap + (i % cols) * (180 + gap),
        top: gap + Math.floor(i / cols) * (180 + gap),
      })),
    )
    .png()
    .toFile(path.join(outDir, 'directions.png'));

  heading('3 · Search-row preview');
  const rowCompetitors = competitors.map((c, i) => ({
    name: c.name,
    signals: iconMap.icons[i]!,
    icon: c.icon,
  }));
  for (const surface of ['light', 'dark'] as const) {
    const row = await renderSearchRow({
      design: designs[0]!,
      appName: brief.appName,
      competitors: rowCompetitors,
      fonts,
      surface,
    });
    await sharp(row.data).toFile(path.join(outDir, `search-row-${surface}.png`));
    console.log(`  search-row-${surface}.png (exportable: ${row.exportable})`);
  }

  heading('4 · Export');
  const manifest = await exportIconKit({
    outDir: path.join(outDir, 'kit'),
    appName: brief.appName,
    design: designs[0]!,
    fonts,
    competitors: rowCompetitors,
  });
  console.log(`  ${manifest.design.name} · ${manifest.preflight.headline}`);
  for (const file of manifest.files) console.log(`      ${file}`);
  for (const note of manifest.notes) console.log(`  · ${note}`);

  console.log(`\n  ${designs.length - blocking}/${designs.length} directions cleared preflight. Written to ${outDir}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
