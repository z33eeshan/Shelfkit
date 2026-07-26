/**
 * End-to-end demo: brief + screens + competitors → Category Map → directions →
 * preflighted set → rendered kit → experiment pack.
 *
 * Run with:  npm run demo
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withBriefDefaults } from '../brief.js';
import { ingestScreens } from '../ingest.js';
import { saturatedCategory, syntheticScreenSet } from '../fixtures.js';
import { buildCategoryMap, summarizeCategoryMap } from '../category/map.js';
import { describeDirection, generateDirections } from '../direction/generate.js';
import { defaultRegistry } from '../text/font.js';
import { DEVICE_CLASSES } from '../spec/play.js';
import { buildSet } from '../pipeline.js';
import { formatReport } from '../preflight/run.js';
import { buildVariants, VARIANT_PRESETS } from '../variants/matrix.js';
import { exportExperimentPack, exportStoreKit } from '../export/kit.js';
import { ARCHETYPE_LABELS } from '../layout/archetypes.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = process.argv[2] ?? path.resolve(here, '../../out');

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
    features: ['Every client in one ledger', 'Reconcile in a single pass', 'Filed before the deadline'],
  });

  heading('1 · Screens');
  const uploads = (await syntheticScreenSet()).map((data, i) => ({ id: `screen-${i + 1}`, data }));
  const ingested = await ingestScreens(uploads, { target: DEVICE_CLASSES.phone_portrait });
  console.log(
    ingested.screens.map((s) => `  ${s.id}: ${s.width}x${s.height} · ${s.kind}${s.statusBarHeight ? ` · status bar ${s.statusBarHeight}px` : ''}`).join('\n'),
  );
  console.log(`  palette: ${ingested.palette.entries.map((e) => e.hex).join(' ')}`);
  for (const warning of ingested.warnings) console.log(`  ! ${warning.message}`);

  heading('2 · Category Map');
  const map = await buildCategoryMap(await saturatedCategory());
  console.log(`  ${summarizeCategoryMap(map)}`);
  console.log('  layout distribution:');
  for (const entry of map.archetypeDistribution) {
    console.log(`    ${(entry.share * 100).toFixed(0).padStart(3)}%  ${entry.label}`);
  }
  console.log(`\n  Differentiation Axis (${(map.differentiationAxis.confidence * 100).toFixed(0)}% confidence)`);
  console.log(`  ${map.differentiationAxis.rationale}`);
  console.log(`\n  ${map.provenanceNote}`);
  if (map.captionPattern.source === 'unavailable') {
    console.log(
      '  Note: caption length and tone need text recognition — not wired up, so those fields are reported as unavailable rather than guessed.',
    );
  }

  heading('3 · Directions (Stand Out)');
  const directions = generateDirections({
    brief,
    brandPalette: ingested.palette,
    categoryMap: map,
    stance: 'stand-out',
  });
  directions.forEach((d, i) => {
    console.log(`  ${i + 1}. ${describeDirection(d)}`);
    console.log(`     ${d.rationale}`);
  });

  const chosen = directions[0]!;

  heading(`4 · Set — ${chosen.name} · ${ARCHETYPE_LABELS[chosen.archetype]}`);
  const built = await buildSet({
    brief,
    screens: ingested.screens,
    direction: chosen,
    device: DEVICE_CLASSES.phone_portrait,
    fonts,
    maxFrames: 5,
  });
  for (const frame of built.frames) {
    const marker = frame.frame.highImpact ? '★' : ' ';
    console.log(
      `  ${marker} ${frame.frame.index}. [${frame.frame.role}] "${frame.caption.text}" (${frame.caption.text.length}/${frame.budget.target} chars)`,
    );
  }
  for (const note of built.notes) console.log(`  · ${note}`);

  heading('5 · Preflight');
  console.log(formatReport(built.preflight));

  heading('6 · Export');
  const kitDir = path.join(outDir, 'kit');
  const manifest = await exportStoreKit({
    outDir: kitDir,
    brief,
    screens: ingested.screens,
    direction: chosen,
    fonts,
    maxFrames: 5,
    featureGraphic: {},
  });
  for (const device of manifest.devices) {
    console.log(`  ${device.label}: ${device.frames.length} frames · ${device.preflight.headline}`);
    for (const frame of device.frames) {
      console.log(`      ${device.directory}/${frame.file}  ${frame.width}x${frame.height}  ${(frame.bytes / 1024).toFixed(0)}KB`);
    }
  }

  if (manifest.featureGraphic) {
    console.log(`  Feature graphic: ${manifest.featureGraphic.options.length} layouts · recommended ${manifest.featureGraphic.recommended?.layout ?? 'none'}`);
    for (const option of manifest.featureGraphic.options) {
      console.log(`      feature-graphic/${option.file}  ${option.headline}`);
    }
  }

  heading('7 · Experiment pack');
  const variants = buildVariants({
    base: chosen,
    brandPalette: ingested.palette,
    count: VARIANT_PRESETS.quick,
  });
  for (const variant of variants) {
    console.log(`  ${variant.name}${variant.isControl ? '  (control)' : ''}`);
    console.log(`      ${variant.change}`);
  }
  const packDir = path.join(outDir, 'experiment');
  const pack = await exportExperimentPack({
    outDir: packDir,
    brief,
    screens: ingested.screens,
    fonts,
    variants,
    devices: ['phone_portrait'],
    maxFrames: 5,
  });
  console.log(`\n  Run order: ${pack.runOrder.join(' → ')}`);
  console.log(`  Written to ${packDir}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
