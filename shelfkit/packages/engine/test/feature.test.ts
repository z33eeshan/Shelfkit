import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { withBriefDefaults } from '../src/brief.js';
import { defaultRegistry } from '../src/text/font.js';
import { ingestScreens } from '../src/ingest.js';
import { saturatedIconCategory, syntheticScreenSet } from '../src/fixtures.js';
import { generateDirections, type CreativeDirection } from '../src/direction/generate.js';
import { buildIconCategoryMap } from '../src/icon/analyze.js';
import { generateIconDesigns } from '../src/icon/generate.js';
import { renderIconPreview } from '../src/icon/render.js';
import { FEATURE_LAYOUTS, composeFeatureGraphic } from '../src/feature/compose.js';
import { buildFeatureGraphic, exportFeatureGraphics } from '../src/feature/export.js';
import {
  FEATURE_GRAPHIC_SPEC,
  featureGraphicSafeAreas,
  validateScreenshotDimensions,
} from '../src/spec/play.js';
import { contains, inkBox, type TextNode } from '../src/layout/types.js';
import { GRID } from '../src/tokens.js';
import type { AppScreen } from '../src/brief.js';

const fonts = defaultRegistry();
const brief = withBriefDefaults({
  appName: 'Ledgerly',
  category: 'finance',
  valueProp: 'Know what you owe before it is due',
  audience: 'solo accountants',
  tone: 'precise',
});

let cached: { direction: CreativeDirection; screen: AppScreen; icon: Buffer } | null = null;

async function setup() {
  if (cached) return cached;
  const ingested = await ingestScreens(
    (await syntheticScreenSet()).map((data, i) => ({ id: `s${i}`, data })),
  );
  const [direction] = generateDirections({
    brief,
    brandPalette: ingested.palette,
    categoryMap: null,
    stance: 'stand-out',
  });
  const iconMap = await buildIconCategoryMap((await saturatedIconCategory()).map((c) => c.icon));
  const [iconDesign] = generateIconDesigns({ brief, brandPalette: ingested.palette, fonts, iconMap });
  cached = {
    direction: direction!,
    screen: ingested.screens[0]!,
    icon: await renderIconPreview(iconDesign!, 320),
  };
  return cached;
}

describe('feature graphic spec', () => {
  it('would be rejected by the screenshot rules, which is why it has its own', () => {
    // 1024x500 is 2.048:1 — outside Play's 1:2 to 2:1 screenshot window. Reusing
    // the screenshot checks here would fail a perfectly valid asset.
    const verdict = validateScreenshotDimensions(
      FEATURE_GRAPHIC_SPEC.width,
      FEATURE_GRAPHIC_SPEC.height,
    );
    expect(verdict.valid).toBe(false);
  });

  it('exposes grid-aligned safe areas with the crop band inside the edge inset', () => {
    const { safe, cropSafe } = featureGraphicSafeAreas();
    for (const box of [safe, cropSafe]) {
      for (const value of Object.values(box)) expect(value % GRID).toBe(0);
    }
    expect(cropSafe.width).toBeLessThan(safe.width);
    expect(cropSafe.x).toBeGreaterThanOrEqual(safe.x);
  });
});

describe('composition', () => {
  it('composes all three layouts at exactly 1024x500', async () => {
    const { direction, screen, icon } = await setup();
    for (const layout of FEATURE_LAYOUTS) {
      const composed = composeFeatureGraphic({ brief, direction, fonts, layout, screen, icon });
      expect(composed.scene.width).toBe(FEATURE_GRAPHIC_SPEC.width);
      expect(composed.scene.height).toBe(FEATURE_GRAPHIC_SPEC.height);
      expect(composed.layout).toBe(layout);
    }
  });

  it('keeps copy inside both the safe area and the crop-safe band', async () => {
    const { direction, screen, icon } = await setup();
    const { safe, cropSafe } = featureGraphicSafeAreas();
    for (const layout of FEATURE_LAYOUTS) {
      const composed = composeFeatureGraphic({ brief, direction, fonts, layout, screen, icon });
      const copy = composed.scene.nodes.filter((n): n is TextNode => n.kind === 'text');
      expect(copy.length).toBeGreaterThan(0);
      for (const node of copy) {
        expect(contains(safe, inkBox(node)), `${layout}/${node.role} outside safe area`).toBe(true);
        expect(contains(cropSafe, inkBox(node)), `${layout}/${node.role} outside crop band`).toBe(true);
      }
    }
  });

  it('falls back with an explanation rather than failing when an asset is missing', async () => {
    const { direction, icon } = await setup();

    const noScreen = composeFeatureGraphic({ brief, direction, fonts, layout: 'screenshot-led', icon });
    expect(noScreen.layout).toBe('benefit-led');
    expect(noScreen.notes.join(' ')).toMatch(/needs an app screen/);

    const noIcon = composeFeatureGraphic({ brief, direction, fonts, layout: 'logo-led' });
    expect(noIcon.layout).toBe('benefit-led');
    expect(noIcon.notes.join(' ')).toMatch(/needs a generated icon/);
  });

  it('inherits the chosen direction rather than inventing its own look', async () => {
    const { direction, screen, icon } = await setup();
    const composed = composeFeatureGraphic({ brief, direction, fonts, layout: 'benefit-led', screen, icon });
    const headline = composed.scene.nodes.find(
      (n): n is TextNode => n.kind === 'text' && n.role === 'caption',
    )!;
    expect(headline.font.family).toBe(direction.type.captionFamily);
    expect(headline.color).toEqual(direction.palette.text);
    expect(composed.scene.background).toEqual(direction.palette.background);
  });
});

describe('feature graphic preflight', () => {
  it('clears every layout', async () => {
    const { direction, screen, icon } = await setup();
    for (const layout of FEATURE_LAYOUTS) {
      const built = await buildFeatureGraphic({ brief, direction, fonts, layout, screen, icon });
      expect(
        built.report.failed,
        `${layout}: ${built.report.checks.filter((c) => c.status === 'fail').map((c) => c.detail).join(' | ')}`,
      ).toBe(0);
      expect(built.report.exportable).toBe(true);
      expect(built.report.total).toBe(8);
    }
  });

  it('confirms visual continuity with the direction', async () => {
    const { direction, screen, icon } = await setup();
    const built = await buildFeatureGraphic({ brief, direction, fonts, layout: 'screenshot-led', screen, icon });
    const continuity = built.report.checks.find((c) => c.id === 'fg-continuity')!;
    expect(continuity.status).toBe('pass');
  });

  it('fails a headline that cannot be set large enough to read', async () => {
    const { direction, screen, icon } = await setup();
    const wordy = {
      ...brief,
      valueProp:
        'Know precisely what every single one of your clients currently owes you long before any of those invoices actually fall due this quarter',
    };
    const built = await buildFeatureGraphic({
      brief: wordy,
      direction,
      fonts,
      layout: 'benefit-led',
      screen,
      icon,
    });
    const legibility = built.report.checks.find((c) => c.id === 'fg-legibility')!;
    const overflow = built.report.checks.find((c) => c.id === 'fg-overflow')!;
    // One or the other must catch it — what must not happen is a silent pass.
    expect([legibility.status, overflow.status]).toContain('fail');
    expect(built.report.exportable).toBe(false);
  });
});

describe('export', () => {
  it('produces an opaque 1024x500 PNG', async () => {
    const { direction, screen, icon } = await setup();
    const built = await buildFeatureGraphic({ brief, direction, fonts, layout: 'benefit-led', screen, icon });
    const meta = await sharp(built.data).metadata();
    expect(meta.width).toBe(1024);
    expect(meta.height).toBe(500);
    expect(meta.format).toBe('png');
    expect(meta.hasAlpha).toBe(false);
  });

  it('produces JPEG without alpha when asked', async () => {
    const { direction, screen, icon } = await setup();
    const built = await buildFeatureGraphic({
      brief,
      direction,
      fonts,
      layout: 'benefit-led',
      screen,
      icon,
      format: 'jpeg',
    });
    const meta = await sharp(built.data).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.hasAlpha).toBe(false);
  });

  it('writes all three layouts and recommends one with a reason', async () => {
    const { direction, screen, icon } = await setup();
    const outDir = `/tmp/shelfkit-feature-${Date.now()}`;
    const manifest = await exportFeatureGraphics({ outDir, brief, direction, fonts, screen, icon });

    expect(manifest.options.length).toBe(3);
    expect(manifest.options.every((o) => o.exportable)).toBe(true);
    // Showing the product beats describing it, directly above the screenshots.
    expect(manifest.recommended?.layout).toBe('screenshot-led');
    expect(manifest.recommended?.reason.length).toBeGreaterThan(20);

    for (const option of manifest.options) {
      const meta = await sharp(`${outDir}/${option.file}`).metadata();
      expect(meta.width).toBe(1024);
    }
  });
});
