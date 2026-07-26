/**
 * Render frame 1 of several directions side by side.
 *
 * A visual check on the composition layer — preflight can pass on a frame that
 * still looks wrong, and the only way to know is to look at it.
 *
 * Run with:  npx tsx src/cli/contact-sheet.ts [outFile]
 */

import path from 'node:path';
import sharp from 'sharp';
import { withBriefDefaults } from '../brief.js';
import { ingestScreens } from '../ingest.js';
import { saturatedCategory, syntheticScreenSet } from '../fixtures.js';
import { buildCategoryMap } from '../category/map.js';
import { generateDirections } from '../direction/generate.js';
import { defaultRegistry } from '../text/font.js';
import { DEVICE_CLASSES } from '../spec/play.js';
import { buildSet } from '../pipeline.js';
import { renderScene } from '../render/raster.js';

const TILE_WIDTH = 300;
const TILE_HEIGHT = 533;
const GAP = 16;

async function main(): Promise<void> {
  const outFile = process.argv[2] ?? path.resolve('out/contact-sheet.png');
  const fonts = defaultRegistry();

  const brief = withBriefDefaults({
    appName: 'Ledgerly',
    category: 'finance',
    valueProp: 'Know what you owe before it is due',
    audience: 'solo accountants',
    tone: 'precise',
    features: ['Every client in one ledger', 'Reconcile in a single pass', 'Filed before the deadline'],
  });

  const ingested = await ingestScreens(
    (await syntheticScreenSet()).map((data, i) => ({ id: `screen-${i + 1}`, data })),
  );
  const map = await buildCategoryMap(await saturatedCategory());
  const directions = generateDirections({
    brief,
    brandPalette: ingested.palette,
    categoryMap: map,
    stance: 'stand-out',
  });

  const tiles: Buffer[] = [];
  for (const direction of directions) {
    const built = await buildSet({
      brief,
      screens: ingested.screens,
      direction,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      maxFrames: 3,
    });
    console.log(`${direction.name.padEnd(16)} ${built.preflight.headline}`);
    const raster = await renderScene(built.scenes[0]!, fonts);
    tiles.push(await sharp(raster.data).resize(TILE_WIDTH, TILE_HEIGHT, { fit: 'fill' }).toBuffer());
  }

  const width = tiles.length * TILE_WIDTH + (tiles.length - 1) * GAP;
  await sharp({
    create: { width, height: TILE_HEIGHT, channels: 3, background: '#ffffff' },
  })
    .composite(tiles.map((input, i) => ({ input, left: i * (TILE_WIDTH + GAP), top: 0 })))
    .png()
    .toFile(outFile);

  console.log(`\nWrote ${outFile}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
