/**
 * Icon direction generation (F9).
 *
 * Eight directions, built as vector compositions rather than generated
 * imagery. The constraint is not stylistic: an icon has to survive being shown
 * at 48px in a Play search row, and only a design whose geometry we know can
 * be checked against that before it ships.
 */

import type { Brief } from '../brief.js';
import {
  type RGB,
  contrastRatio,
  darken,
  ensureContrast,
  hslToRgb,
  isDark,
  lighten,
  mix,
  parseHex,
  rgbToHsl,
} from '../color/core.js';
import type { Palette } from '../color/palette.js';
import type { Fill } from '../layout/types.js';
import type { FontRegistry } from '../text/font.js';
import { ICON_GRID, type Motif, type MotifId, MOTIFS, motifsForCategory } from './motifs.js';
import type { IconCategoryMap } from './analyze.js';

export type IconGround = 'brand' | 'dark' | 'light' | 'gradient';

/** Radius of the design circle the mark must stay inside, in grid units. */
export const MARK_RADIUS = Math.round(ICON_GRID * 0.29);

/** Default stroke weight, in grid units. ~4px once scaled to 48. */
export const MARK_STROKE = 46;

export interface IconDesign {
  id: string;
  name: string;
  /** One line, shown under the preview. */
  rationale: string;
  ground: IconGround;
  background: Fill;
  backgroundBase: RGB;
  markColor: RGB;
  motifId: MotifId;
  motif: Motif;
  /** Contrast between mark and ground, as built. */
  markContrast: number;
}

function iconPalette(
  ground: IconGround,
  accent: RGB,
): { background: Fill; base: RGB; mark: RGB } {
  const hsl = rgbToHsl(accent);
  let base: RGB;
  let background: Fill;

  switch (ground) {
    case 'brand':
      // Push toward a lightness that can carry a high-contrast mark without
      // abandoning the brand hue.
      base = hslToRgb({ h: hsl.h, s: Math.min(0.92, Math.max(0.5, hsl.s)), l: hsl.l > 0.55 ? 0.72 : 0.42 });
      background = { type: 'solid', color: base };
      break;
    case 'dark':
      base = hslToRgb({ h: hsl.h, s: 0.2, l: 0.11 });
      background = { type: 'solid', color: base };
      break;
    case 'light':
      base = hslToRgb({ h: hsl.h, s: 0.08, l: 0.95 });
      background = { type: 'solid', color: base };
      break;
    case 'gradient': {
      const from = lighten(accent, 0.06);
      const to = darken(mix(accent, { r: 20, g: 18, b: 34 }, 0.55), 0.06);
      base = mix(from, to, 0.5);
      background = { type: 'linear', from, to, angle: 145 };
      break;
    }
  }

  // The mark is the thing that has to read at 48px, so it gets the full AA
  // treatment rather than a decorative tint.
  const preferred = isDark(base) ? lighten(base, 0.75) : darken(base, 0.7);
  const mark = ensureContrast(preferred, base, 4.5);
  return { background, base, mark };
}

interface Recipe {
  ground: IconGround;
  name: string;
}

const RECIPES: Recipe[] = [
  { ground: 'brand', name: 'Brand Solid' },
  { ground: 'dark', name: 'Night' },
  { ground: 'light', name: 'Paper' },
  { ground: 'gradient', name: 'Depth' },
];

export interface GenerateIconsOptions {
  brief: Brief;
  brandPalette: Palette;
  fonts: FontRegistry;
  iconMap?: IconCategoryMap | null;
  count?: number;
}

function rationaleFor(
  recipe: Recipe,
  motifId: MotifId,
  iconMap: IconCategoryMap | null | undefined,
): string {
  const shape = `${MOTIFS[motifId] ? motifId : 'mark'} mark on a ${recipe.ground} ground`;
  if (!iconMap) {
    return `${shape}. No competitor icons analysed — add them to see how this sits in your category's search row.`;
  }
  const norm = iconMap.differentiation.categoryNorm;
  const pct = Math.round((iconMap.backgroundFamilyCounts[0]?.share ?? 0) * 100);
  const groundFamily = recipe.ground === 'gradient' ? 'brand' : recipe.ground;

  if (groundFamily !== norm && pct >= 60) {
    return `${shape}. ${pct}% of your category's icons sit on a ${norm} ground — this one will not disappear into the row.`;
  }
  if (groundFamily === norm) {
    return `${shape}. Shares your category's ${norm} ground, so it relies on the mark rather than the color to stand apart.`;
  }
  return `${shape}. Your category's icons are not settled on a ground, so this leads with your own brand color.`;
}

/**
 * Generate icon directions.
 *
 * Diversity is enforced on motif first and ground second: two icons with the
 * same mark in different colors are one idea, and the mark is what a user
 * recognises in a launcher six months later.
 */
export function generateIconDesigns(options: GenerateIconsOptions): IconDesign[] {
  const { brief, brandPalette, fonts, iconMap } = options;
  const count = options.count ?? 8;
  const accent = brief.brandColor ? parseHex(brief.brandColor) : brandPalette.accent;

  const motifIds = motifsForCategory(brief.category);
  const font = fonts.resolve({ family: 'Grotesk', weight: 700 });

  const designs: IconDesign[] = [];
  for (let i = 0; i < count; i++) {
    const recipe = RECIPES[i % RECIPES.length]!;
    const motifId = motifIds[i % motifIds.length]!;
    const { background, base, mark } = iconPalette(recipe.ground, accent);

    const motif = MOTIFS[motifId]!({
      cx: ICON_GRID / 2,
      cy: ICON_GRID / 2,
      r: MARK_RADIUS,
      stroke: MARK_STROKE,
      appName: brief.appName,
      font,
    });

    designs.push({
      id: `icon-${recipe.ground}-${motifId}`,
      name: `${recipe.name} ${motif.label}`,
      rationale: rationaleFor(recipe, motifId, iconMap),
      ground: recipe.ground,
      background,
      backgroundBase: base,
      markColor: mark,
      motifId,
      motif,
      markContrast: contrastRatio(mark, base),
    });
  }

  return designs;
}
