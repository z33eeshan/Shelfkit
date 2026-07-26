import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { withBriefDefaults } from '../src/brief.js';
import { defaultRegistry } from '../src/text/font.js';
import { ingestScreens } from '../src/ingest.js';
import { saturatedIconCategory, syntheticIcon, syntheticScreenSet } from '../src/fixtures.js';
import { analyzeIcon, buildIconCategoryMap } from '../src/icon/analyze.js';
import { ICON_GRID, MOTIFS, motifsForCategory } from '../src/icon/motifs.js';
import { MARK_RADIUS, MARK_STROKE, generateIconDesigns, type IconDesign } from '../src/icon/generate.js';
import { renderAdaptiveLayers, renderDensitySet, renderIconPreview, renderStoreIcon } from '../src/icon/render.js';
import { runIconPreflight } from '../src/icon/preflight.js';
import { renderSearchRow } from '../src/icon/searchrow.js';
import { ICON_SPEC } from '../src/spec/play.js';
import { contrastRatio } from '../src/color/core.js';

const fonts = defaultRegistry();
const brief = withBriefDefaults({
  appName: 'Ledgerly',
  category: 'finance',
  valueProp: 'Know what you owe before it is due',
  audience: 'solo accountants',
  tone: 'precise',
});

async function designs(): Promise<IconDesign[]> {
  const ingested = await ingestScreens(
    (await syntheticScreenSet()).map((data, i) => ({ id: `s${i}`, data })),
  );
  const iconMap = await buildIconCategoryMap((await saturatedIconCategory()).map((c) => c.icon));
  return generateIconDesigns({ brief, brandPalette: ingested.palette, fonts, iconMap });
}

describe('motif library', () => {
  const font = fonts.resolve({ family: 'Grotesk', weight: 700 });
  const ctx = {
    cx: ICON_GRID / 2,
    cy: ICON_GRID / 2,
    r: MARK_RADIUS,
    stroke: MARK_STROKE,
    appName: 'Ledgerly',
    font,
  };

  it('every motif produces drawable geometry', () => {
    for (const [id, build] of Object.entries(MOTIFS)) {
      const motif = build(ctx);
      expect(motif.paths.length, `${id} has no paths`).toBeGreaterThan(0);
      for (const p of motif.paths) expect(p.d.length, `${id} path is empty`).toBeGreaterThan(4);
    }
  });

  it('every motif declares a feature width that survives the 48px check', () => {
    for (const [id, build] of Object.entries(MOTIFS)) {
      const motif = build(ctx);
      const widest = Math.max(motif.strokeUnits, motif.minFeatureUnits);
      const at48 = (widest / ICON_GRID) * ICON_SPEC.legibilitySize;
      expect(at48, `${id} renders a ${at48.toFixed(2)}px feature at 48px`).toBeGreaterThanOrEqual(2);
    }
  });

  it('suggests category-appropriate motifs and always falls back', () => {
    expect(motifsForCategory('finance')[0]).toBe('ledger');
    expect(motifsForCategory('health')[0]).toBe('pulse');
    // An unknown category still yields usable neutral marks.
    expect(motifsForCategory('zzz-unknown').length).toBeGreaterThan(2);
  });
});

describe('competitor icon analysis', () => {
  it('measures ground, coverage and contrast', async () => {
    const signals = await analyzeIcon(await syntheticIcon({ background: '#0e1016', mark: '#4f7cff' }));
    expect(signals.backgroundFamily).toBe('dark');
    expect(signals.markCoverage).toBeGreaterThan(0.1);
    expect(signals.markContrast).toBeGreaterThan(1);
  });

  it('separates a single glyph from a compound mark', async () => {
    const single = await analyzeIcon(await syntheticIcon({}));
    const compound = await analyzeIcon(await syntheticIcon({ compound: true }));
    expect(compound.componentCount).toBeGreaterThan(single.componentCount);
  });

  it('names the open position in a saturated icon category', async () => {
    const map = await buildIconCategoryMap((await saturatedIconCategory()).map((c) => c.icon));
    expect(map.backgroundFamilyCounts[0]!.value).toBe('dark');
    expect(map.differentiation.contrastMove).toMatch(/light|brand/);
    expect(map.provenanceNote).toMatch(/never copy/i);
  });

  it('scales confidence with how many icons were analysed', async () => {
    const one = await buildIconCategoryMap([await syntheticIcon({})]);
    const many = await buildIconCategoryMap((await saturatedIconCategory()).map((c) => c.icon));
    expect(one.differentiation.confidence).toBeLessThan(many.differentiation.confidence);
  });
});

describe('icon direction generation', () => {
  it('produces eight designs with distinct motifs', async () => {
    const list = await designs();
    expect(list.length).toBe(8);
    expect(new Set(list.map((d) => d.motifId)).size).toBe(8);
  });

  it('builds every mark to clear AA against its own ground', async () => {
    for (const design of await designs()) {
      expect(contrastRatio(design.markColor, design.backgroundBase), design.name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('gives each design its own rationale', async () => {
    const list = await designs();
    for (const design of list) expect(design.rationale.length).toBeGreaterThan(20);
  });
});

describe('icon preflight', () => {
  it('clears every generated design', async () => {
    for (const design of await designs()) {
      const report = await runIconPreflight(design);
      expect(
        report.failed,
        `${design.name}: ${report.checks.filter((c) => c.status === 'fail').map((c) => c.detail).join(' | ')}`,
      ).toBe(0);
      expect(report.exportable).toBe(true);
    }
  });

  it('fails a mark too thin to survive a search row', async () => {
    const [base] = await designs();
    const font = fonts.resolve({ family: 'Grotesk', weight: 700 });
    // A hairline stroke looks fine at 512 and disappears at 48 — exactly the
    // failure this check exists for.
    const thin: IconDesign = {
      ...base!,
      motif: MOTIFS.check!({
        cx: ICON_GRID / 2,
        cy: ICON_GRID / 2,
        r: MARK_RADIUS,
        stroke: 8,
        appName: 'Ledgerly',
        font,
      }),
    };
    const report = await runIconPreflight(thin);
    const legibility = report.checks.find((c) => c.id === 'legible-48')!;
    expect(legibility.status).toBe('fail');
    expect(legibility.detail).toMatch(/below the 2px floor|vanishes/);
  });

  it('fails a mark that cannot be seen against its ground', async () => {
    const [base] = await designs();
    const invisible: IconDesign = {
      ...base!,
      markColor: base!.backgroundBase,
      markContrast: 1,
    };
    const report = await runIconPreflight(invisible);
    expect(report.checks.find((c) => c.id === 'mark-contrast')!.status).toBe('fail');
    expect(report.exportable).toBe(false);
  });

  it('warns when the icon will not separate from a Play surface', async () => {
    const list = await designs();
    // The near-white "Paper" ground cannot hold an edge on a white row.
    const paper = list.find((d) => d.ground === 'light')!;
    const report = await runIconPreflight(paper);
    expect(report.measurements.lightSurfaceContrast).toBeLessThan(1.2);
    expect(report.checks.find((c) => c.id === 'surface-light')!.status).toBe('warn');
    // A warning must never block the download.
    expect(report.exportable).toBe(true);
  });
});

describe('exported icon assets', () => {
  it('exports a 512 square, fully opaque store icon with no baked corners', async () => {
    const [design] = await designs();
    const icon = await renderStoreIcon(design!);
    const meta = await sharp(icon).metadata();
    expect(meta.width).toBe(ICON_SPEC.width);
    expect(meta.height).toBe(ICON_SPEC.height);
    expect(meta.format).toBe('png');

    const { data, info } = await sharp(icon).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number): [number, number, number, number] => {
      const i = (y * info.width + x) * info.channels;
      return [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!];
    };
    // Play rounds the icon itself; a baked corner shows as a notch inside its
    // mask, so the corner must be opaque ground, identical to the edge.
    const corner = at(0, 0);
    const edge = at(0, Math.floor(info.height / 2));
    expect(corner[3]).toBe(255);
    expect(Math.abs(corner[0] - edge[0])).toBeLessThan(60);
  });

  it('rounds only the preview, never the store asset', async () => {
    const [design] = await designs();
    const preview = await renderIconPreview(design!, 128);
    const { data } = await sharp(preview).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(data[3] ?? 255).toBeLessThan(40); // preview corner is cut away
  });

  it('produces adaptive layers with a transparent foreground', async () => {
    const [design] = await designs();
    const layers = await renderAdaptiveLayers(design!);

    const fg = await sharp(layers.foreground).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let opaque = 0;
    for (let i = 3; i < fg.data.length; i += fg.info.channels) if (fg.data[i]! > 200) opaque++;
    const share = opaque / (fg.info.width * fg.info.height);
    // The mark only — a foreground that filled the canvas would defeat masking.
    expect(share).toBeGreaterThan(0.005);
    expect(share).toBeLessThan(0.4);

    const bg = await sharp(layers.background).stats();
    expect(bg.channels.length).toBeGreaterThanOrEqual(3);
  });

  it('exports the full Android density set at the right sizes', async () => {
    const [design] = await designs();
    const set = await renderDensitySet(design!);
    expect(set.map((d) => d.name)).toEqual(ICON_SPEC.densities.map((d) => d.name));
    for (const asset of set) {
      const meta = await sharp(asset.data).metadata();
      expect(meta.width).toBe(asset.size);
    }
  });
});

describe('search-row preview', () => {
  it('is exportable with abstracted competitors and not with real artwork', async () => {
    const [design] = await designs();
    const competitors = await saturatedIconCategory();
    const rows = await Promise.all(
      competitors.map(async (c) => ({ name: c.name, signals: await analyzeIcon(c.icon), icon: c.icon })),
    );

    const abstract = await renderSearchRow({ design: design!, appName: 'Ledgerly', competitors: rows, fonts });
    expect(abstract.exportable).toBe(true);

    // Real competitor artwork is a screen-only comparison — never written out.
    const actual = await renderSearchRow({
      design: design!,
      appName: 'Ledgerly',
      competitors: rows,
      fonts,
      competitorRendering: 'actual',
    });
    expect(actual.exportable).toBe(false);
  });

  it('renders both Play surfaces', async () => {
    const [design] = await designs();
    const competitors = await saturatedIconCategory();
    const rows = await Promise.all(
      competitors.map(async (c) => ({ name: c.name, signals: await analyzeIcon(c.icon) })),
    );
    for (const surface of ['light', 'dark'] as const) {
      const row = await renderSearchRow({ design: design!, appName: 'Ledgerly', competitors: rows, fonts, surface });
      const meta = await sharp(row.data).metadata();
      expect(meta.width).toBe(720);
      expect(meta.height).toBeGreaterThan(400);
    }
  });
});
