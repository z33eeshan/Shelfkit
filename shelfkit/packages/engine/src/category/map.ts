/**
 * The Category Map and the Differentiation Axis.
 *
 * Every other tool in this space answers "what does my category look like?"
 * This module answers that and then the question that actually matters:
 * "given that, what should I do instead?" The saturation scoring is the
 * mechanism — a dimension where four of five competitors agree is a dimension
 * where the fifth position is empty.
 */

import { type Palette, extractCombinedPalette } from '../color/palette.js';
import { toHex } from '../color/core.js';
import { ARCHETYPE_LABELS, type ArchetypeId } from '../layout/archetypes.js';
import { type FrameSignals, analyzeFrame } from './analyze.js';

export interface CompetitorInput {
  /** Display name. Used in the frame-1 wall and nowhere else. */
  name: string;
  /** Listing frames in store order. Frame 1 first. */
  frames: Buffer[];
  /** Where these came from, for the provenance note shown in the UI. */
  source: 'play-listing' | 'upload';
}

export interface CompetitorProfile {
  name: string;
  source: CompetitorInput['source'];
  frames: FrameSignals[];
  /** Frame 1 gets its own slot — it is the one Play shows in search results. */
  frameOne: FrameSignals | null;
}

export type SaturationDimension =
  | 'background-family'
  | 'layout-archetype'
  | 'device-treatment'
  | 'text-position'
  | 'text-density';

export interface SaturationFinding {
  dimension: SaturationDimension;
  label: string;
  dominantValue: string;
  /** Fraction of analysed frames sharing the dominant value, 0..1. */
  share: number;
  counts: { value: string; count: number }[];
}

export interface DifferentiationAxis {
  dimension: SaturationDimension;
  categoryNorm: string;
  contrastMove: string;
  /** Plain-language advice, written for the Category Map screen. */
  rationale: string;
  /** 0..1 — how strongly the evidence supports the recommendation. */
  confidence: number;
}

export interface CaptionPattern {
  /**
   * Captions live inside competitor screenshots as pixels, so length and tone
   * are only knowable with text recognition. We report what we measured and
   * are explicit about what we did not, rather than inventing a number.
   */
  source: 'recognized' | 'unavailable';
  meanLength: number | null;
  benefitLedRatio: number | null;
  caseStyle: 'sentence' | 'title' | 'upper' | 'mixed' | null;
  /** Always available — the share of frame area competitors give to copy. */
  meanTextShare: number;
}

export interface CategoryMap {
  competitors: CompetitorProfile[];
  framesAnalyzed: number;
  palette: Palette;
  paletteStrip: { hex: string; share: number }[];
  archetypeDistribution: { archetype: ArchetypeId; label: string; count: number; share: number }[];
  captionPattern: CaptionPattern;
  saturation: SaturationFinding[];
  /** Mean of the top saturation shares — how conformist the category is. */
  saturationScore: number;
  differentiationAxis: DifferentiationAxis;
  frameOneWall: { competitor: string; signals: FrameSignals }[];
  /** Shown verbatim in the UI. Part of the product, not a comment. */
  provenanceNote: string;
}

/** Optional OCR hook. Supplying one upgrades `captionPattern.source`. */
export interface TextRecognizer {
  recognize(image: Buffer): Promise<string[]>;
}

const PROVENANCE_NOTE =
  'We analyse style patterns — palettes, layout skeletons, text density. We never copy competitor assets into your output.';

function tally(values: string[]): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count);
}

function finding(
  dimension: SaturationDimension,
  label: string,
  values: string[],
): SaturationFinding {
  const counts = tally(values);
  const top = counts[0];
  return {
    dimension,
    label,
    dominantValue: top?.value ?? 'unknown',
    share: top && values.length > 0 ? top.count / values.length : 0,
    counts,
  };
}

/** For each saturated position, the move that reads as deliberately different. */
const CONTRAST_MOVES: Record<SaturationDimension, Record<string, string>> = {
  'background-family': {
    dark: 'a light, editorial ground',
    light: 'a deep, high-contrast ground',
    brand: 'a neutral ground that lets one accent carry the frame',
  },
  'layout-archetype': {
    'centered-device': 'a cropped bleed that fills the frame',
    'angled-device': 'a squared-off, centred composition',
    'cropped-bleed': 'a contained device with generous margin',
    'split-panel': 'a full-bleed screen with overlaid copy',
    'full-bleed-screen': 'a split panel that gives copy its own block',
    'text-above-device': 'copy below the device, weighted to the base',
    'text-below-device': 'copy above the device, leading the eye down',
    collage: 'a single hero device, uncluttered',
  },
  'device-treatment': {
    framed: 'an unframed, cropped screen',
    unframed: 'a framed device that signals a real product',
  },
  'text-position': {
    above: 'copy set below the device',
    below: 'copy set above the device',
    overlay: 'copy given its own block, off the imagery',
    none: 'a frame that leads with a written benefit',
  },
  'text-density': {
    heavy: 'a single short line per frame',
    light: 'a benefit line with one supporting clause',
  },
};

function densityBucket(share: number): 'heavy' | 'light' {
  return share > 0.18 ? 'heavy' : 'light';
}

function chooseAxis(findings: SaturationFinding[], framesAnalyzed: number): DifferentiationAxis {
  // Rank by share, then prefer dimensions a viewer reads first: ground and
  // layout are visible at thumbnail size; text position is not.
  const weight: Record<SaturationDimension, number> = {
    'background-family': 1.0,
    'layout-archetype': 0.95,
    'device-treatment': 0.8,
    'text-position': 0.7,
    'text-density': 0.65,
  };

  const ranked = [...findings].sort((a, b) => b.share * weight[b.dimension] - a.share * weight[a.dimension]);
  const top = ranked[0]!;
  const move = CONTRAST_MOVES[top.dimension]?.[top.dominantValue] ?? 'a deliberately different treatment';

  const pct = Math.round(top.share * 100);
  const rationale =
    top.share >= 0.6
      ? `${pct}% of the frames we analysed use ${describeValue(top)}. The open position in your category is ${move}.`
      : `Your category is unsettled — no single ${top.label.toLowerCase()} dominates (${pct}% at most). Matching convention buys little here, so lead with your own palette and pick the layout that suits your screens.`;

  return {
    dimension: top.dimension,
    categoryNorm: top.dominantValue,
    contrastMove: move,
    rationale,
    // Confidence tracks both how lopsided the evidence is and how much of it
    // there is. A 100% share across one frame is not a finding, and reporting
    // it as certainty is how a differentiation tool starts giving confident
    // bad advice. Full weight arrives at eight analysed frames.
    confidence: Math.min(1, top.share * Math.min(1, framesAnalyzed / 8)),
  };
}

function describeValue(f: SaturationFinding): string {
  switch (f.dimension) {
    case 'background-family':
      return `a ${f.dominantValue} background`;
    case 'layout-archetype':
      return `the ${ARCHETYPE_LABELS[f.dominantValue as ArchetypeId] ?? f.dominantValue} layout`;
    case 'device-treatment':
      return `a ${f.dominantValue} device`;
    case 'text-position':
      return `copy positioned ${f.dominantValue} the device`;
    case 'text-density':
      return `${f.dominantValue} text density`;
  }
}

export interface BuildCategoryMapOptions {
  recognizer?: TextRecognizer;
  /** Cap frames per competitor. Frame 1 is always included. */
  maxFramesPerCompetitor?: number;
}

export async function buildCategoryMap(
  competitors: CompetitorInput[],
  options: BuildCategoryMapOptions = {},
): Promise<CategoryMap> {
  if (competitors.length === 0) {
    throw new Error('Category Map needs at least one competitor listing.');
  }
  const cap = options.maxFramesPerCompetitor ?? 5;

  const profiles: CompetitorProfile[] = [];
  const allFrames: FrameSignals[] = [];
  const paletteSources: Buffer[] = [];

  for (const competitor of competitors) {
    const frames: FrameSignals[] = [];
    for (const buf of competitor.frames.slice(0, cap)) {
      frames.push(await analyzeFrame(buf));
      paletteSources.push(buf);
    }
    allFrames.push(...frames);
    profiles.push({
      name: competitor.name,
      source: competitor.source,
      frames,
      frameOne: frames[0] ?? null,
    });
  }

  const palette = await extractCombinedPalette(paletteSources, 6);

  const archetypeCounts = tally(allFrames.map((f) => f.archetype));
  const archetypeDistribution = archetypeCounts.map((c) => ({
    archetype: c.value as ArchetypeId,
    label: ARCHETYPE_LABELS[c.value as ArchetypeId] ?? c.value,
    count: c.count,
    share: c.count / allFrames.length,
  }));

  const findings: SaturationFinding[] = [
    finding('background-family', 'Background family', allFrames.map((f) => f.backgroundFamily)),
    finding('layout-archetype', 'Layout archetype', allFrames.map((f) => f.archetype)),
    finding('device-treatment', 'Device treatment', allFrames.map((f) => (f.framed ? 'framed' : 'unframed'))),
    finding('text-position', 'Copy position', allFrames.map((f) => f.textPosition)),
    finding('text-density', 'Text density', allFrames.map((f) => densityBucket(f.textShare))),
  ];

  const meanTextShare = allFrames.reduce((a, f) => a + f.textShare, 0) / allFrames.length;
  const captionPattern = await buildCaptionPattern(competitors, meanTextShare, options.recognizer);

  const saturationScore =
    findings.map((f) => f.share).sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0) / 3;

  return {
    competitors: profiles,
    framesAnalyzed: allFrames.length,
    palette,
    paletteStrip: palette.entries.map((e) => ({ hex: e.hex, share: e.share })),
    archetypeDistribution,
    captionPattern,
    saturation: findings,
    saturationScore,
    differentiationAxis: chooseAxis(findings, allFrames.length),
    frameOneWall: profiles
      .filter((p) => p.frameOne)
      .map((p) => ({ competitor: p.name, signals: p.frameOne! })),
    provenanceNote: PROVENANCE_NOTE,
  };
}

const BENEFIT_MARKERS =
  /\b(so you|never|without|in seconds|finally|stop|save|less|more|your|you)\b/i;

async function buildCaptionPattern(
  competitors: CompetitorInput[],
  meanTextShare: number,
  recognizer?: TextRecognizer,
): Promise<CaptionPattern> {
  if (!recognizer) {
    return {
      source: 'unavailable',
      meanLength: null,
      benefitLedRatio: null,
      caseStyle: null,
      meanTextShare,
    };
  }

  const captions: string[] = [];
  for (const competitor of competitors) {
    for (const frame of competitor.frames) {
      captions.push(...(await recognizer.recognize(frame)));
    }
  }
  const usable = captions.map((c) => c.trim()).filter((c) => c.length >= 4);
  if (usable.length === 0) {
    return { source: 'unavailable', meanLength: null, benefitLedRatio: null, caseStyle: null, meanTextShare };
  }

  const upper = usable.filter((c) => c === c.toUpperCase()).length / usable.length;
  const title =
    usable.filter((c) => c.split(/\s+/).every((w) => /^[A-Z]/.test(w))).length / usable.length;

  let caseStyle: CaptionPattern['caseStyle'] = 'mixed';
  if (upper > 0.5) caseStyle = 'upper';
  else if (title > 0.5) caseStyle = 'title';
  else if (upper < 0.2 && title < 0.3) caseStyle = 'sentence';

  return {
    source: 'recognized',
    meanLength: usable.reduce((a, c) => a + c.length, 0) / usable.length,
    benefitLedRatio: usable.filter((c) => BENEFIT_MARKERS.test(c)).length / usable.length,
    caseStyle,
    meanTextShare,
  };
}

/** One-line summary for logs and the CLI. */
export function summarizeCategoryMap(map: CategoryMap): string {
  const top = map.archetypeDistribution[0];
  return [
    `${map.competitors.length} competitors · ${map.framesAnalyzed} frames`,
    top ? `${Math.round(top.share * 100)}% ${top.label}` : null,
    `saturation ${(map.saturationScore * 100).toFixed(0)}%`,
    `palette ${map.paletteStrip.slice(0, 3).map((p) => p.hex).join(' ')}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export { toHex };
