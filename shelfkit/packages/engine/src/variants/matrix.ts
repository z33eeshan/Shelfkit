/**
 * The variant matrix (F7).
 *
 * A variant that changes three things at once is not a test — when it wins you
 * cannot say what won. So every variant here moves exactly one axis away from
 * the control, carries the hypothesis that motivated it, and is named after
 * what it actually is. `v03_dark_benefit-led_framed` is still readable three
 * weeks later when the experiment concludes; `variant_3` is not.
 */

import type { Palette } from '../color/palette.js';
import type { RGB } from '../color/core.js';
import {
  type CreativeDirection,
  type Ground,
  buildDirectionPalette,
} from '../direction/generate.js';
import type { ArchetypeId } from '../layout/archetypes.js';
import type { DeviceTreatment } from '../layout/types.js';

export type VariantAxis =
  | 'caption-framing'
  | 'background'
  | 'device-treatment'
  | 'text-position'
  | 'frame-one-subject'
  | 'density';

export const VARIANT_PRESETS = {
  quick: 5,
  full: 10,
  studio: 20,
} as const;

export type VariantPreset = keyof typeof VARIANT_PRESETS;

/** What frame 1 leads with. Its own axis because frame 1 carries the most weight. */
export type FrameOneSubject = 'hero-screen' | 'benefit-statement' | 'social-proof';

export interface Variant {
  id: string;
  /** Descriptive, filesystem-safe: `v03_dark_benefit-led_framed`. */
  name: string;
  /** Null for the control. */
  axis: VariantAxis | null;
  /** What this variant changed, in words. */
  change: string;
  /** What we expect and why — goes straight into the hypothesis sheet. */
  hypothesis: string;
  direction: CreativeDirection;
  frameOneSubject: FrameOneSubject;
  isControl: boolean;
  /**
   * True when the variant moves more than one axis. Only used past the
   * single-axis budget, and always labelled — a factorial cell explores, it
   * does not attribute.
   */
  factorial: boolean;
}

const HYPOTHESES: Record<VariantAxis, (from: string, to: string) => string> = {
  'caption-framing': (from, to) =>
    `Copy framed as ${to} rather than ${from} will convert better because installs follow an outcome the reader wants, not a feature list.`,
  background: (from, to) =>
    `A ${to} ground will outperform ${from} by standing apart in the search result row, where every listing is competing at thumbnail size.`,
  'device-treatment': (from, to) =>
    `A ${to} device will outperform ${from} by making the app's own UI larger and more legible before the tap.`,
  'text-position': (from, to) =>
    `Copy placed ${to} the device will outperform ${from} because it is read before the eye reaches the screenshot.`,
  'frame-one-subject': (from, to) =>
    `Leading frame 1 with ${to} instead of ${from} will lift install rate, since frame 1 is the only frame most viewers see.`,
  density: (from, to) =>
    `A ${to} treatment will outperform ${from} by giving the reader one thing to take away per frame.`,
};

const GROUND_ALTERNATIVES: Record<Ground, Ground[]> = {
  light: ['dark', 'brand'],
  dark: ['light', 'brand'],
  brand: ['dark', 'light'],
  tinted: ['dark', 'brand'],
  gradient: ['light', 'brand'],
};

const TREATMENT_ALTERNATIVES: Record<DeviceTreatment, DeviceTreatment[]> = {
  framed: ['cropped-bleed', 'angled'],
  'cropped-bleed': ['framed', 'angled'],
  angled: ['framed', 'cropped-bleed'],
  bare: ['framed', 'cropped-bleed'],
};

/** Layouts that put copy above vs below the device — the text-position axis. */
const TEXT_ABOVE: ArchetypeId[] = ['centered-device', 'angled-device', 'cropped-bleed', 'text-above-device', 'collage'];
const TEXT_BELOW: ArchetypeId[] = ['text-below-device', 'split-panel'];

function archetypeForTreatment(base: ArchetypeId, treatment: DeviceTreatment): ArchetypeId {
  if (treatment === 'cropped-bleed') return 'cropped-bleed';
  if (treatment === 'angled') return 'angled-device';
  if (treatment === 'bare') return 'full-bleed-screen';
  return TEXT_BELOW.includes(base) ? base : 'centered-device';
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function nameFor(index: number, direction: CreativeDirection, subject: FrameOneSubject): string {
  const parts = [
    `v${String(index).padStart(2, '0')}`,
    slug(direction.ground),
    slug(direction.captionStyle),
    slug(direction.deviceTreatment),
  ];
  if (subject !== 'hero-screen') parts.push(slug(subject));
  return parts.join('_');
}

interface AxisMove {
  axis: VariantAxis;
  fromLabel: string;
  toLabel: string;
  apply(direction: CreativeDirection): CreativeDirection;
  subject?: FrameOneSubject;
}

function movesFor(base: CreativeDirection, brand: Palette, brandColor?: RGB): AxisMove[] {
  const moves: AxisMove[] = [];

  for (const ground of GROUND_ALTERNATIVES[base.ground] ?? []) {
    moves.push({
      axis: 'background',
      fromLabel: base.ground,
      toLabel: ground,
      apply: (d) => ({ ...d, ground, palette: buildDirectionPalette(ground, brand, brandColor) }),
    });
  }

  for (const treatment of TREATMENT_ALTERNATIVES[base.deviceTreatment] ?? []) {
    moves.push({
      axis: 'device-treatment',
      fromLabel: base.deviceTreatment,
      toLabel: treatment,
      apply: (d) => ({
        ...d,
        deviceTreatment: treatment,
        archetype: archetypeForTreatment(d.archetype, treatment),
      }),
    });
  }

  const flippedStyle = base.captionStyle === 'benefit-led' ? 'feature-led' : 'benefit-led';
  moves.push({
    axis: 'caption-framing',
    fromLabel: base.captionStyle,
    toLabel: flippedStyle,
    apply: (d) => ({ ...d, captionStyle: flippedStyle }),
  });

  const above = TEXT_ABOVE.includes(base.archetype);
  const flippedArchetype: ArchetypeId = above ? 'text-below-device' : 'text-above-device';
  moves.push({
    axis: 'text-position',
    fromLabel: above ? 'above the device' : 'below the device',
    toLabel: above ? 'below the device' : 'above the device',
    apply: (d) => ({ ...d, archetype: flippedArchetype, deviceTreatment: 'framed' }),
  });

  const flippedDensity = base.density === 'minimal' ? 'detailed' : 'minimal';
  moves.push({
    axis: 'density',
    fromLabel: base.density,
    toLabel: flippedDensity,
    apply: (d) => ({ ...d, density: flippedDensity }),
  });

  for (const subject of ['benefit-statement', 'social-proof'] as FrameOneSubject[]) {
    moves.push({
      axis: 'frame-one-subject',
      fromLabel: 'the hero screen',
      toLabel: subject.replace('-', ' '),
      apply: (d) => d,
      subject,
    });
  }

  return moves;
}

export interface BuildVariantsOptions {
  base: CreativeDirection;
  brandPalette: Palette;
  brandColor?: RGB;
  count: number;
}

/**
 * Build the variant set. The control is always variant 1 — an experiment
 * without one is a comparison between two guesses.
 */
export function buildVariants(options: BuildVariantsOptions): Variant[] {
  const { base, brandPalette, brandColor } = options;
  const count = Math.max(2, options.count);

  const variants: Variant[] = [
    {
      id: 'v01',
      name: nameFor(1, base, 'hero-screen'),
      axis: null,
      change: 'Control — the direction as generated.',
      hypothesis: 'Baseline. Everything else is measured against this.',
      direction: base,
      frameOneSubject: 'hero-screen',
      isControl: true,
      factorial: false,
    },
  ];

  const moves = movesFor(base, brandPalette, brandColor);

  for (const move of moves) {
    if (variants.length >= count) break;
    const direction = move.apply({ ...base, id: `${base.id}-${move.axis}-${slug(move.toLabel)}` });
    const subject = move.subject ?? 'hero-screen';
    variants.push({
      id: `v${String(variants.length + 1).padStart(2, '0')}`,
      name: nameFor(variants.length + 1, direction, subject),
      axis: move.axis,
      change: `${move.axis.replace(/-/g, ' ')}: ${move.fromLabel} → ${move.toLabel}`,
      hypothesis: HYPOTHESES[move.axis](move.fromLabel, move.toLabel),
      direction,
      frameOneSubject: subject,
      isControl: false,
      factorial: false,
    });
  }

  // Past the single-axis budget we pair moves, and label them honestly: a
  // factorial cell tells you a combination works, not which half did the work.
  outer: for (let i = 0; i < moves.length; i++) {
    for (let j = i + 1; j < moves.length; j++) {
      if (variants.length >= count) break outer;
      const a = moves[i]!;
      const b = moves[j]!;
      if (a.axis === b.axis) continue;
      const direction = b.apply(a.apply({ ...base, id: `${base.id}-${a.axis}-${b.axis}` }));
      const subject = b.subject ?? a.subject ?? 'hero-screen';
      variants.push({
        id: `v${String(variants.length + 1).padStart(2, '0')}`,
        name: `${nameFor(variants.length + 1, direction, subject)}_x`,
        axis: a.axis,
        change: `${a.axis.replace(/-/g, ' ')} + ${b.axis.replace(/-/g, ' ')} (combined)`,
        hypothesis: `Exploratory: ${a.toLabel} combined with ${b.toLabel}. A win here does not attribute to either change on its own — treat it as a direction to test properly, not a result.`,
        direction,
        frameOneSubject: subject,
        isControl: false,
        factorial: true,
      });
    }
  }

  return variants.slice(0, count);
}

export function variantCountFor(preset: VariantPreset): number {
  return VARIANT_PRESETS[preset];
}
