/**
 * Feature graphic demo: chosen direction → three layouts → preflight → export.
 *
 * Run with:  npm run demo:feature
 */

import path from 'node:path';
import sharp from 'sharp';
import { withBriefDefaults } from '../brief.js';
import { ingestScreens } from '../ingest.js';
import { saturatedCategory, saturatedIconCategory, syntheticScreenSet } from '../fixtures.js';
import { buildCategoryMap } from '../category/map.js';
import { generateDirections } from '../direction/generate.js';
import { defaultRegistry } from '../text/font.js';
import { buildIconCategoryMap } from '../icon/analyze.js';
import { generateIconDesigns } from '../icon/generate.js';
import { renderIconPreview } from '../icon/render.js';
import { FEATURE_LAYOUT_LABELS } from '../feature/compose.js';
import { exportFeatureGraphics, buildFeatureGraphic } from '../feature/export.js';
import { formatFeatureReport } from '../feature/preflight.js';
import { FEATURE_LAYOUTS } from '../feature/compose.js';

const outDir = process.argv[2] ?? path.resolve('out/feature');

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
  const map = await buildCategoryMap(await saturatedCategory());
  const [direction] = generateDirections({
    brief,
    brandPalette: ingested.palette,
    categoryMap: map,
    stance: 'stand-out',
  });

  const iconMap = await buildIconCategoryMap((await saturatedIconCategory()).map((c) => c.icon));
  const [iconDesign] = generateIconDesigns({
    brief,
    brandPalette: ingested.palette,
    fonts,
    iconMap,
  });
  const icon = await renderIconPreview(iconDesign!, 320);

  console.log(`Direction: ${direction!.name} — ${direction!.rationale}\n`);

  const tiles: Buffer[] = [];
  for (const layout of FEATURE_LAYOUTS) {
    const graphic = await buildFeatureGraphic({
      brief,
      direction: direction!,
      fonts,
      layout,
      screen: ingested.screens[0],
      icon,
    });
    console.log(`${FEATURE_LAYOUT_LABELS[layout].padEnd(16)} ${graphic.report.headline}`);
    if (!graphic.report.exportable) console.log(formatFeatureReport(graphic.report));
    for (const note of graphic.notes) console.log(`    · ${note}`);
    tiles.push(await sharp(graphic.data).resize(512, 250, { fit: 'fill' }).toBuffer());
  }

  const gap = 16;
  await sharp({
    create: { width: 512 + gap * 2, height: tiles.length * 250 + gap * (tiles.length + 1), channels: 3, background: '#e9eaee' },
  })
    .composite(tiles.map((input, i) => ({ input, left: gap, top: gap + i * (250 + gap) })))
    .png()
    .toFile(path.join(outDir, 'layouts.png'));

  const manifest = await exportFeatureGraphics({
    outDir,
    brief,
    direction: direction!,
    fonts,
    screen: ingested.screens[0],
    icon,
  });

  console.log(`\nRecommended: ${manifest.recommended?.layout ?? 'none'}`);
  if (manifest.recommended) console.log(`  ${manifest.recommended.reason}`);
  console.log(`\nWritten to ${outDir}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
