import { describe, expect, it } from 'vitest';
import { withBriefDefaults } from '../src/brief.js';
import { ingestScreens } from '../src/ingest.js';
import { syntheticScreenSet } from '../src/fixtures.js';
import { defaultRegistry } from '../src/text/font.js';
import { DEVICE_CLASSES } from '../src/spec/play.js';
import { generateDirections } from '../src/direction/generate.js';
import { buildSet } from '../src/pipeline.js';
import { CHECKS, runChecks } from '../src/preflight/checks.js';
import { runPreflight } from '../src/preflight/run.js';
import { contrastRatio } from '../src/color/core.js';
import type { TextNode } from '../src/layout/types.js';

const fonts = defaultRegistry();
const brief = withBriefDefaults({
  appName: 'Ledgerly',
  category: 'finance',
  valueProp: 'Know what you owe before it is due',
  audience: 'solo accountants',
  tone: 'precise',
  features: ['Every client in one ledger', 'Reconcile in a single pass', 'Filed before the deadline'],
});

async function setup() {
  const uploads = (await syntheticScreenSet()).map((data, i) => ({ id: `screen-${i + 1}`, data }));
  const ingested = await ingestScreens(uploads);
  const directions = generateDirections({
    brief,
    brandPalette: ingested.palette,
    categoryMap: null,
    stance: 'stand-out',
  });
  return { ingested, directions };
}

describe('the fourteen checks', () => {
  it('has exactly fourteen, numbered 1-14 with no gaps', () => {
    expect(CHECKS.length).toBe(14);
    expect(CHECKS.map((c) => c.number)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(new Set(CHECKS.map((c) => c.id)).size).toBe(14);
  });

  it('covers all four groups', () => {
    const groups = new Set(CHECKS.map((c) => c.group));
    expect([...groups].sort()).toEqual(['color', 'layout', 'store-spec', 'typography']);
  });
});

describe('generated sets clear preflight', () => {
  it('passes 14/14 for every direction on every device class', async () => {
    const { ingested, directions } = await setup();

    for (const direction of directions) {
      for (const device of Object.values(DEVICE_CLASSES)) {
        const built = await buildSet({
          brief,
          screens: ingested.screens,
          direction,
          device,
          fonts,
          maxFrames: 5,
        });
        expect(
          built.preflight.failed,
          `${direction.name} on ${device.id}: ${built.preflight.checks
            .filter((c) => c.status === 'fail')
            .map((c) => c.detail)
            .join(' | ')}`,
        ).toBe(0);
        expect(built.preflight.exportable).toBe(true);
      }
    }
  });
});

describe('auto-resolution', () => {
  it('fixes low-contrast copy rather than exporting it', async () => {
    const { ingested, directions } = await setup();
    const built = await buildSet({
      brief,
      screens: ingested.screens,
      direction: directions[0]!,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      maxFrames: 3,
    });

    // Break it the way a careless palette override would.
    const scene = built.scenes[0]!;
    const caption = scene.nodes.find((n): n is TextNode => n.kind === 'text' && n.role === 'caption')!;
    caption.color = { ...caption.measuredAgainst };
    expect(contrastRatio(caption.color, caption.measuredAgainst)).toBeLessThan(4.5);

    const report = runPreflight({
      scenes: built.scenes,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      target: { format: 'png24', hasAlpha: false, colorProfile: 'srgb' },
    });

    expect(contrastRatio(caption.color, caption.measuredAgainst)).toBeGreaterThanOrEqual(4.5);
    expect(report.resolutions.some((r) => r.checkNumber === 9)).toBe(true);
    // And it tells the user what it changed.
    expect(report.resolutions.find((r) => r.checkNumber === 9)!.message).toMatch(/contrast/);
  });

  it('snaps off-grid elements back to the grid', async () => {
    const { ingested, directions } = await setup();
    const built = await buildSet({
      brief,
      screens: ingested.screens,
      direction: directions[0]!,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      maxFrames: 2,
    });

    const scene = built.scenes[0]!;
    const caption = scene.nodes.find((n): n is TextNode => n.kind === 'text' && n.role === 'caption')!;
    caption.box = { ...caption.box, x: caption.box.x + 3 };

    const report = runPreflight({
      scenes: built.scenes,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      target: { format: 'png24', hasAlpha: false, colorProfile: 'srgb' },
    });
    expect(caption.box.x % 8).toBe(0);
    expect(report.failed).toBe(0);
  });

  it('terminates instead of looping when a fix cannot help', async () => {
    const { ingested, directions } = await setup();
    const built = await buildSet({
      brief,
      screens: ingested.screens,
      direction: directions[0]!,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      maxFrames: 3,
    });

    const report = runPreflight({
      scenes: built.scenes,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      target: { format: 'png24', hasAlpha: false, colorProfile: 'srgb' },
    });
    // A clean set needs no resolutions at all — repeated identical entries were
    // the signature of the non-convergent safe-area fixer.
    const messages = report.resolutions.map((r) => r.message);
    expect(new Set(messages).size).toBe(messages.length);
  });
});

describe('store-spec checks catch real rejection causes', () => {
  it('fails an export carrying an alpha channel', async () => {
    const { ingested, directions } = await setup();
    const built = await buildSet({
      brief,
      screens: ingested.screens,
      direction: directions[0]!,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      maxFrames: 2,
    });
    const results = runChecks({
      scenes: built.scenes,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      target: { format: 'png24', hasAlpha: true, colorProfile: 'srgb' },
    });
    const format = results.filter((r) => r.number === 13);
    expect(format.some((r) => r.status === 'fail')).toBe(true);
    expect(format.map((r) => r.detail).join(' ')).toMatch(/transparency|alpha/i);
  });

  it('fails a set with only one frame', async () => {
    const { ingested, directions } = await setup();
    const built = await buildSet({
      brief,
      screens: ingested.screens.slice(0, 1),
      direction: directions[0]!,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      maxFrames: 1,
    });
    const count = built.preflight.checks.filter((r) => r.number === 14);
    expect(count.some((r) => r.status === 'fail')).toBe(true);
    expect(built.preflight.exportable).toBe(false);
  });

  it('fails a caption whose glyphs the chosen font cannot draw', async () => {
    const { ingested, directions } = await setup();
    const built = await buildSet({
      brief,
      screens: ingested.screens,
      direction: directions[0]!,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      maxFrames: 2,
    });

    const caption = built.scenes[0]!.nodes.find(
      (n): n is TextNode => n.kind === 'text' && n.role === 'caption',
    )!;
    caption.font = { family: 'Grotesk', weight: 700 };
    caption.fit = { ...caption.fit, lines: ['提前知道你欠了多少'] };

    const results = runChecks({
      scenes: built.scenes,
      device: DEVICE_CLASSES.phone_portrait,
      fonts,
      target: { format: 'png24', hasAlpha: false, colorProfile: 'srgb' },
    });
    const coverage = results.filter((r) => r.number === 6);
    expect(coverage.some((r) => r.status === 'fail')).toBe(true);
    expect(coverage.map((r) => r.detail).join(' ')).toMatch(/no glyph/);
  });
});
