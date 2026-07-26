import { describe, expect, it } from 'vitest';
import { buildCategoryMap } from '../src/category/map.js';
import { saturatedCategory, syntheticCompetitorFrame, syntheticScreenSet } from '../src/fixtures.js';
import { ingestScreens } from '../src/ingest.js';
import { withBriefDefaults } from '../src/brief.js';
import { generateDirections } from '../src/direction/generate.js';
import { buildVariants, VARIANT_PRESETS } from '../src/variants/matrix.js';
import { contrastRatio } from '../src/color/core.js';
import { CONTRAST } from '../src/tokens.js';

const brief = withBriefDefaults({
  appName: 'Ledgerly',
  category: 'finance',
  valueProp: 'Know what you owe before it is due',
  audience: 'solo accountants',
  tone: 'precise',
});

async function brandPalette() {
  const uploads = (await syntheticScreenSet()).map((data, i) => ({ id: `s${i}`, data }));
  return (await ingestScreens(uploads)).palette;
}

describe('Category Map', () => {
  it('detects a saturated category and names the open position', async () => {
    const map = await buildCategoryMap(await saturatedCategory());

    expect(map.framesAnalyzed).toBeGreaterThan(4);
    expect(map.saturationScore).toBeGreaterThan(0.6);
    expect(map.differentiationAxis.contrastMove).toBeTruthy();
    // The recommendation must not be the thing the category already does.
    expect(map.differentiationAxis.contrastMove).not.toContain(map.differentiationAxis.categoryNorm);
  });

  it('is honest that caption tone needs text recognition', async () => {
    const map = await buildCategoryMap(await saturatedCategory());
    expect(map.captionPattern.source).toBe('unavailable');
    expect(map.captionPattern.meanLength).toBeNull();
    // What we can measure from pixels, we do report.
    expect(map.captionPattern.meanTextShare).toBeGreaterThanOrEqual(0);
  });

  it('states the no-copying policy as product surface, not a comment', async () => {
    const map = await buildCategoryMap(await saturatedCategory());
    expect(map.provenanceNote).toMatch(/never copy/i);
  });

  it('lowers confidence when there is little evidence', async () => {
    const thin = await buildCategoryMap([
      { name: 'Only one', frames: [await syntheticCompetitorFrame({})], source: 'upload' },
    ]);
    const rich = await buildCategoryMap(await saturatedCategory());
    expect(thin.differentiationAxis.confidence).toBeLessThan(rich.differentiationAxis.confidence);
  });
});

describe('creative directions', () => {
  it('returns exactly five, and never more', async () => {
    const palette = await brandPalette();
    const map = await buildCategoryMap(await saturatedCategory());
    const directions = generateDirections({ brief, brandPalette: palette, categoryMap: map, stance: 'stand-out' });
    expect(directions.length).toBe(5);
  });

  it('gives every direction a distinct layout and its own rationale', async () => {
    const palette = await brandPalette();
    const map = await buildCategoryMap(await saturatedCategory());
    const directions = generateDirections({ brief, brandPalette: palette, categoryMap: map, stance: 'stand-out' });

    expect(new Set(directions.map((d) => d.archetype)).size).toBe(directions.length);
    // Five options carrying one sentence is one option shown five times.
    expect(new Set(directions.map((d) => d.rationale)).size).toBe(directions.length);
  });

  it('builds palettes that already clear the contrast rule', async () => {
    const palette = await brandPalette();
    const map = await buildCategoryMap(await saturatedCategory());
    for (const stance of ['stand-out', 'fit-in'] as const) {
      for (const direction of generateDirections({ brief, brandPalette: palette, categoryMap: map, stance })) {
        expect(
          contrastRatio(direction.palette.text, direction.palette.backgroundBase),
          `${direction.name} (${stance})`,
        ).toBeGreaterThanOrEqual(CONTRAST.text);
      }
    }
  });

  it('says so plainly when there are no competitors to reason from', async () => {
    const palette = await brandPalette();
    const directions = generateDirections({ brief, brandPalette: palette, categoryMap: null, stance: 'stand-out' });
    expect(directions[0]!.rationale).toMatch(/No competitors analysed/);
  });

  it('picks different directions for Fit In than for Stand Out', async () => {
    const palette = await brandPalette();
    const map = await buildCategoryMap(await saturatedCategory());
    const stand = generateDirections({ brief, brandPalette: palette, categoryMap: map, stance: 'stand-out' });
    const fit = generateDirections({ brief, brandPalette: palette, categoryMap: map, stance: 'fit-in' });
    expect(stand.map((d) => d.archetype)).not.toEqual(fit.map((d) => d.archetype));
  });
});

describe('variant matrix', () => {
  it('always includes a control', async () => {
    const palette = await brandPalette();
    const [base] = generateDirections({ brief, brandPalette: palette, categoryMap: null, stance: 'stand-out' });
    const variants = buildVariants({ base: base!, brandPalette: palette, count: VARIANT_PRESETS.quick });
    expect(variants.filter((v) => v.isControl).length).toBe(1);
    expect(variants[0]!.isControl).toBe(true);
  });

  it('moves exactly one axis per variant in the quick preset', async () => {
    const palette = await brandPalette();
    const [base] = generateDirections({ brief, brandPalette: palette, categoryMap: null, stance: 'stand-out' });
    const variants = buildVariants({ base: base!, brandPalette: palette, count: VARIANT_PRESETS.quick });
    for (const variant of variants.filter((v) => !v.isControl)) {
      expect(variant.factorial, `${variant.name} should be single-axis`).toBe(false);
      expect(variant.axis).toBeTruthy();
      expect(variant.hypothesis.length).toBeGreaterThan(20);
    }
  });

  it('names variants descriptively and uniquely', async () => {
    const palette = await brandPalette();
    const [base] = generateDirections({ brief, brandPalette: palette, categoryMap: null, stance: 'stand-out' });
    const variants = buildVariants({ base: base!, brandPalette: palette, count: VARIANT_PRESETS.full });

    expect(new Set(variants.map((v) => v.name)).size).toBe(variants.length);
    for (const variant of variants) {
      expect(variant.name).not.toMatch(/^variant_\d+$/);
      expect(variant.name).toMatch(/^v\d\d_/);
    }
  });

  it('labels combined-axis variants as exploratory rather than attributable', async () => {
    const palette = await brandPalette();
    const [base] = generateDirections({ brief, brandPalette: palette, categoryMap: null, stance: 'stand-out' });
    const variants = buildVariants({ base: base!, brandPalette: palette, count: VARIANT_PRESETS.studio });
    const factorial = variants.filter((v) => v.factorial);
    expect(factorial.length).toBeGreaterThan(0);
    for (const variant of factorial) {
      expect(variant.hypothesis).toMatch(/does not attribute/i);
    }
  });

  it('keeps every variant palette contrast-safe', async () => {
    const palette = await brandPalette();
    const [base] = generateDirections({ brief, brandPalette: palette, categoryMap: null, stance: 'stand-out' });
    for (const variant of buildVariants({ base: base!, brandPalette: palette, count: VARIANT_PRESETS.full })) {
      expect(
        contrastRatio(variant.direction.palette.text, variant.direction.palette.backgroundBase),
        variant.name,
      ).toBeGreaterThanOrEqual(CONTRAST.text);
    }
  });
});
