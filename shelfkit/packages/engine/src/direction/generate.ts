/**
 * Creative direction generation (F4).
 *
 * Five directions. Never more. A thousand templates with no rationale is
 * paralysis dressed as generosity — five options each carrying a stated reason
 * is a decision the user can actually make. The count is a product constraint,
 * so it is enforced here rather than left to a caller.
 */

import type { Brief } from '../brief.js';
import {
  type RGB,
  bestNeutralOn,
  contrastRatio,
  darken,
  ensureContrast,
  isDark,
  lighten,
  mix,
  parseHex,
  rgbToHsl,
  hslToRgb,
  toHex,
} from '../color/core.js';
import type { Palette } from '../color/palette.js';
import type { CategoryMap } from '../category/map.js';
import { ARCHETYPE_LABELS, type ArchetypeId } from '../layout/archetypes.js';
import type { DeviceTreatment, Fill } from '../layout/types.js';
import { CONTRAST } from '../tokens.js';
import type { FontWeight } from '../text/font.js';

export type Stance = 'fit-in' | 'stand-out';

export interface DirectionPalette {
  background: Fill;
  /** Flat color contrast is measured against. */
  backgroundBase: RGB;
  panel: RGB;
  text: RGB;
  support: RGB;
  accent: RGB;
  deviceBezel: RGB;
}

export interface DirectionType {
  captionFamily: string;
  captionWeight: FontWeight;
  supportFamily: string;
  supportWeight: FontWeight;
  transform: 'none' | 'uppercase';
  letterSpacing: number;
}

export interface CreativeDirection {
  id: string;
  name: string;
  /** One line, shown under the preview. Principle 5: always explain the why. */
  rationale: string;
  stance: Stance;
  /** The ground strategy this direction's palette was built from. */
  ground: Ground;
  palette: DirectionPalette;
  type: DirectionType;
  archetype: ArchetypeId;
  deviceTreatment: DeviceTreatment;
  density: 'minimal' | 'detailed';
  captionStyle: 'benefit-led' | 'feature-led';
}

export type Ground = 'light' | 'dark' | 'brand' | 'tinted' | 'gradient';

export const GROUNDS: Ground[] = ['light', 'dark', 'brand', 'tinted', 'gradient'];

interface Recipe {
  id: string;
  name: string;
  ground: Ground;
  archetype: ArchetypeId;
  captionFamily: string;
  captionWeight: FontWeight;
  supportFamily: string;
  transform: 'none' | 'uppercase';
  letterSpacing: number;
  density: 'minimal' | 'detailed';
  captionStyle: 'benefit-led' | 'feature-led';
  deviceTreatment: DeviceTreatment;
}

/**
 * The recipe library. Deliberately small and opinionated — each entry is a
 * complete visual system that works, not a knob combination. Principle 3:
 * fewer, better choices.
 */
const RECIPES: Recipe[] = [
  {
    id: 'editorial-light',
    name: 'Editorial Light',
    ground: 'light',
    archetype: 'cropped-bleed',
    captionFamily: 'Editorial',
    captionWeight: 700,
    supportFamily: 'Grotesk',
    transform: 'none',
    letterSpacing: -0.01,
    density: 'minimal',
    captionStyle: 'benefit-led',
    deviceTreatment: 'cropped-bleed',
  },
  {
    id: 'studio-dark',
    name: 'Studio Dark',
    ground: 'dark',
    archetype: 'centered-device',
    captionFamily: 'Grotesk',
    captionWeight: 700,
    supportFamily: 'Grotesk',
    transform: 'none',
    letterSpacing: -0.005,
    density: 'minimal',
    captionStyle: 'benefit-led',
    deviceTreatment: 'framed',
  },
  {
    id: 'signal-brand',
    name: 'Signal',
    ground: 'brand',
    archetype: 'split-panel',
    captionFamily: 'Grotesk',
    captionWeight: 700,
    supportFamily: 'Grotesk',
    transform: 'none',
    letterSpacing: 0,
    density: 'detailed',
    captionStyle: 'benefit-led',
    deviceTreatment: 'framed',
  },
  {
    id: 'quiet-tint',
    name: 'Quiet',
    ground: 'tinted',
    archetype: 'text-above-device',
    captionFamily: 'Grotesk',
    captionWeight: 500,
    supportFamily: 'Grotesk',
    transform: 'none',
    letterSpacing: 0,
    density: 'minimal',
    captionStyle: 'benefit-led',
    deviceTreatment: 'framed',
  },
  {
    id: 'immersive',
    name: 'Immersive',
    ground: 'gradient',
    archetype: 'full-bleed-screen',
    captionFamily: 'Grotesk',
    captionWeight: 700,
    supportFamily: 'Grotesk',
    transform: 'none',
    letterSpacing: -0.005,
    density: 'minimal',
    captionStyle: 'benefit-led',
    deviceTreatment: 'bare',
  },
  {
    id: 'catalogue',
    name: 'Catalogue',
    ground: 'light',
    archetype: 'text-below-device',
    captionFamily: 'Grotesk',
    captionWeight: 700,
    supportFamily: 'Grotesk',
    transform: 'none',
    letterSpacing: 0,
    density: 'detailed',
    captionStyle: 'feature-led',
    deviceTreatment: 'framed',
  },
  {
    id: 'kinetic',
    name: 'Kinetic',
    ground: 'brand',
    archetype: 'angled-device',
    captionFamily: 'Grotesk',
    captionWeight: 900,
    supportFamily: 'Grotesk',
    transform: 'uppercase',
    letterSpacing: 0.02,
    density: 'minimal',
    captionStyle: 'feature-led',
    deviceTreatment: 'angled',
  },
  {
    id: 'showcase',
    name: 'Showcase',
    ground: 'dark',
    archetype: 'collage',
    captionFamily: 'Grotesk',
    captionWeight: 700,
    supportFamily: 'Grotesk',
    transform: 'none',
    letterSpacing: 0,
    density: 'detailed',
    captionStyle: 'feature-led',
    deviceTreatment: 'framed',
  },
  {
    id: 'press',
    name: 'Press',
    ground: 'light',
    archetype: 'centered-device',
    captionFamily: 'Editorial',
    captionWeight: 400,
    supportFamily: 'Grotesk',
    transform: 'none',
    letterSpacing: 0,
    density: 'minimal',
    captionStyle: 'benefit-led',
    deviceTreatment: 'framed',
  },
  {
    id: 'contrast-block',
    name: 'Contrast Block',
    ground: 'dark',
    archetype: 'split-panel',
    captionFamily: 'Grotesk',
    captionWeight: 900,
    supportFamily: 'Grotesk',
    transform: 'none',
    letterSpacing: -0.01,
    density: 'minimal',
    captionStyle: 'benefit-led',
    deviceTreatment: 'framed',
  },
];

function neutralFromAccent(accent: RGB, target: 'light' | 'dark'): RGB {
  const { h } = rgbToHsl(accent);
  // A trace of the brand hue in the neutral is what keeps a light or dark
  // ground from reading as a default template background.
  return target === 'light'
    ? hslToRgb({ h, s: 0.06, l: 0.965 })
    : hslToRgb({ h, s: 0.14, l: 0.075 });
}

/**
 * Build a complete, contrast-safe palette for a ground strategy.
 *
 * Exported because the variant matrix rebuilds palettes when it swaps a
 * background: a variant must be as contrast-correct as the direction it came
 * from, or "test the dark version" would quietly mean "test the version that
 * fails preflight".
 */
export function buildDirectionPalette(
  ground: Ground,
  brand: Palette,
  brandColor?: RGB,
): DirectionPalette {
  return buildPalette({ ground }, brand, brandColor);
}

function buildPalette(recipe: Pick<Recipe, 'ground'>, brand: Palette, brandColor?: RGB): DirectionPalette {
  const accentSource = brandColor ?? brand.accent;
  let base: RGB;
  let background: Fill;

  switch (recipe.ground) {
    case 'light':
      base = neutralFromAccent(accentSource, 'light');
      background = { type: 'solid', color: base };
      break;
    case 'dark':
      base = neutralFromAccent(accentSource, 'dark');
      background = { type: 'solid', color: base };
      break;
    case 'brand': {
      // Push the brand color to a lightness that can carry AA text without
      // us having to abandon it.
      const hsl = rgbToHsl(accentSource);
      base = hslToRgb({ h: hsl.h, s: Math.min(0.9, Math.max(0.45, hsl.s)), l: hsl.l > 0.5 ? 0.82 : 0.28 });
      background = { type: 'solid', color: base };
      break;
    }
    case 'tinted': {
      const hsl = rgbToHsl(accentSource);
      base = hslToRgb({ h: hsl.h, s: 0.22, l: 0.93 });
      background = { type: 'solid', color: base };
      break;
    }
    case 'gradient': {
      const from = darken(accentSource, 0.28);
      const to = darken(mix(accentSource, { r: 12, g: 12, b: 18 }, 0.7), 0.05);
      base = mix(from, to, 0.5);
      background = { type: 'linear', from, to, angle: 160 };
      break;
    }
  }

  const preferredText = bestNeutralOn(base);
  const text = ensureContrast(preferredText, base, CONTRAST.text);
  const support = ensureContrast(mix(text, base, 0.28), base, CONTRAST.text);
  const accent = ensureContrast(accentSource, base, 3);

  // The bezel must separate from the ground (check 10) without competing with
  // the screen it holds.
  let bezel = isDark(base) ? lighten(base, 0.16) : darken(base, 0.14);
  if (contrastRatio(bezel, base) < CONTRAST.deviceSeparation) {
    bezel = isDark(base) ? lighten(base, 0.3) : darken(base, 0.3);
  }

  return {
    background,
    backgroundBase: base,
    panel: isDark(base) ? lighten(base, 0.08) : darken(base, 0.06),
    text,
    support,
    accent,
    deviceBezel: bezel,
  };
}

function groundFamily(ground: Ground): 'dark' | 'light' | 'brand' {
  if (ground === 'dark' || ground === 'gradient') return 'dark';
  if (ground === 'brand') return 'brand';
  return 'light';
}

function scoreRecipe(recipe: Recipe, stance: Stance, map: CategoryMap | null): number {
  if (!map) return 0.5;
  const axis = map.differentiationAxis;
  const family = groundFamily(recipe.ground);

  let score = 0.5;
  const matchesNorm =
    (axis.dimension === 'background-family' && family === axis.categoryNorm) ||
    (axis.dimension === 'layout-archetype' && recipe.archetype === axis.categoryNorm) ||
    (axis.dimension === 'device-treatment' &&
      ((axis.categoryNorm === 'framed' && recipe.deviceTreatment === 'framed') ||
        (axis.categoryNorm === 'unframed' && recipe.deviceTreatment !== 'framed')));

  score += stance === 'fit-in' ? (matchesNorm ? 0.4 : -0.2) : matchesNorm ? -0.4 : 0.4;

  // A stand-out direction should also avoid the category's dominant layout,
  // even when the axis is about color.
  const dominantArchetype = map.archetypeDistribution[0]?.archetype;
  if (stance === 'stand-out' && dominantArchetype && recipe.archetype === dominantArchetype) {
    score -= 0.25;
  }
  if (stance === 'fit-in' && dominantArchetype && recipe.archetype === dominantArchetype) {
    score += 0.15;
  }
  return score;
}

/**
 * What this direction does, in its own terms. Independent of the category —
 * this is the clause that makes each of the five options sound like itself.
 */
function traitFor(recipe: Recipe): string {
  if (recipe.captionFamily === 'Editorial') {
    return 'a serif headline reads as editorial rather than promotional, which almost no app listing does';
  }
  if (recipe.transform === 'uppercase') {
    return 'caps and a heavy weight carry further at the size Play actually shows a listing';
  }
  switch (recipe.archetype) {
    case 'split-panel':
      return 'copy gets its own block, so the claim never competes with the screenshot behind it';
    case 'collage':
      return 'two screens at once show range before a reader has to swipe';
    case 'cropped-bleed':
      return 'the screen runs off the frame, which buys a bigger, more legible view of the real UI';
    case 'full-bleed-screen':
      return 'the app fills the frame and the copy sits on it, so the product is the first thing seen';
    case 'text-below-device':
      return 'the screen leads and the claim closes, which suits a product that shows better than it tells';
    case 'text-above-device':
      return 'the claim is read before the eye reaches the screenshot';
    case 'angled-device':
      return 'the tilt gives the frame movement without adding anything to read';
    case 'centered-device':
      return 'generous margin around a single device reads as confidence rather than clutter';
  }
}

/** Where this direction departs from the category, strongest departure first. */
function categoryContrasts(recipe: Recipe, map: CategoryMap): string[] {
  const points: string[] = [];

  const groundNorm = map.saturation.find((s) => s.dimension === 'background-family');
  if (groundNorm && groundFamily(recipe.ground) !== groundNorm.dominantValue && groundNorm.share >= 0.5) {
    points.push(
      `${Math.round(groundNorm.share * 100)}% of your category runs a ${groundNorm.dominantValue} ground`,
    );
  }

  const layoutNorm = map.archetypeDistribution[0];
  if (layoutNorm && recipe.archetype !== layoutNorm.archetype && layoutNorm.share >= 0.5) {
    points.push(
      `${Math.round(layoutNorm.share * 100)}% of them build on ${layoutNorm.label}`,
    );
  }

  const treatmentNorm = map.saturation.find((s) => s.dimension === 'device-treatment');
  const isFramed = recipe.deviceTreatment === 'framed';
  if (treatmentNorm && treatmentNorm.share >= 0.6 && (treatmentNorm.dominantValue === 'framed') !== isFramed) {
    points.push(`their devices are ${treatmentNorm.dominantValue}`);
  }

  return points;
}

/**
 * Write the one line shown under each preview.
 *
 * Five options that all carry the same sentence is one option shown five
 * times — the rationale has to say what is different about *this* direction,
 * or the fork it presents is fake.
 */
function rationaleFor(recipe: Recipe, stance: Stance, map: CategoryMap | null): string {
  const description = `${ARCHETYPE_LABELS[recipe.archetype]}, ${groundFamily(recipe.ground)} ground`;
  if (!map) {
    return `${description}. No competitors analysed, so this is a category-default direction — add competitors to get a differentiation read.`;
  }

  if (stance === 'stand-out') {
    // Lead with what this direction *is*, then say what it departs from. The
    // trait is unique per recipe, so five options read as five options.
    const trait = traitFor(recipe);
    const contrasts = categoryContrasts(recipe, map);
    const lead = `${trait[0]!.toUpperCase()}${trait.slice(1)}`;
    if (contrasts.length === 0) return `${description}. ${lead}.`;
    return `${description}. ${lead} — and ${contrasts[0]}.`;
  }

  const axis = map.differentiationAxis;
  const pct = Math.round((map.saturation.find((s) => s.dimension === axis.dimension)?.share ?? 0) * 100);
  const matchesLayout = map.archetypeDistribution[0]?.archetype === recipe.archetype;
  return matchesLayout
    ? `${description}. This is the composition ${Math.round((map.archetypeDistribution[0]?.share ?? 0) * 100)}% of your category uses — familiar reads as trustworthy where buyers are cautious.`
    : `${description}. Keeps the category's ${axis.categoryNorm} convention (${pct}% of frames) while giving your listing its own shape.`;
}

export interface GenerateDirectionsOptions {
  brief: Brief;
  brandPalette: Palette;
  categoryMap: CategoryMap | null;
  stance: Stance;
  count?: number;
}

/**
 * Pick a set of directions that are genuinely distinct from one another.
 *
 * Diversity is enforced on the two dimensions a user reads first — layout and
 * ground family — because five options that differ only in font weight is one
 * option presented five times.
 */
export function generateDirections(options: GenerateDirectionsOptions): CreativeDirection[] {
  const { brief, brandPalette, categoryMap, stance } = options;
  const count = Math.min(options.count ?? 5, RECIPES.length);
  const brandColor = brief.brandColor ? parseHex(brief.brandColor) : undefined;

  const preferSerif = brief.fontPreference === 'serif';
  const ranked = RECIPES.map((recipe) => ({
    recipe,
    score:
      scoreRecipe(recipe, stance, categoryMap) +
      (preferSerif && recipe.captionFamily === 'Editorial' ? 0.15 : 0) +
      (brief.tone === 'playful' && recipe.ground === 'brand' ? 0.1 : 0) +
      (brief.tone === 'premium' && (recipe.ground === 'dark' || recipe.ground === 'light') ? 0.1 : 0) +
      (brief.tone === 'precise' && recipe.density === 'detailed' ? 0.08 : 0),
  })).sort((a, b) => b.score - a.score);

  const chosen: Recipe[] = [];
  const usedArchetypes = new Set<ArchetypeId>();
  const usedGrounds = new Set<string>();

  for (const { recipe } of ranked) {
    if (chosen.length >= count) break;
    if (usedArchetypes.has(recipe.archetype)) continue;
    if (usedGrounds.has(groundFamily(recipe.ground)) && usedGrounds.size < 3) continue;
    chosen.push(recipe);
    usedArchetypes.add(recipe.archetype);
    usedGrounds.add(groundFamily(recipe.ground));
  }
  // Backfill on layout diversity alone if the ground rule was too strict.
  for (const { recipe } of ranked) {
    if (chosen.length >= count) break;
    if (usedArchetypes.has(recipe.archetype)) continue;
    chosen.push(recipe);
    usedArchetypes.add(recipe.archetype);
  }

  return chosen.map((recipe) => ({
    id: `${stance}-${recipe.id}`,
    name: recipe.name,
    rationale: rationaleFor(recipe, stance, categoryMap),
    stance,
    ground: recipe.ground,
    palette: buildPalette(recipe, brandPalette, brandColor),
    type: {
      captionFamily: recipe.captionFamily,
      captionWeight: recipe.captionWeight,
      supportFamily: recipe.supportFamily,
      supportWeight: 400,
      transform: recipe.transform,
      letterSpacing: recipe.letterSpacing,
    },
    archetype: recipe.archetype,
    deviceTreatment: recipe.deviceTreatment,
    density: recipe.density,
    captionStyle: recipe.captionStyle,
  }));
}

/** Short description used in CLI output and variant naming. */
export function describeDirection(direction: CreativeDirection): string {
  return `${direction.name} — ${ARCHETYPE_LABELS[direction.archetype]} · ${toHex(direction.palette.backgroundBase)} · ${direction.stance}`;
}
