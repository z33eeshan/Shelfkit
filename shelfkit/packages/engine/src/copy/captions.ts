/**
 * Caption generation (F6).
 *
 * Two rules make this different from a font picker with an AI button on it:
 *
 * 1. The character budget comes from the layout, not from the model. The box
 *    is measured first and the copy is written to fit it, so copy can never
 *    break layout — by construction, not by retry.
 * 2. Output is validated before it is accepted. A caption over budget, or
 *    carrying the vocabulary that makes a listing sound machine-written, is
 *    rejected and regenerated or compressed.
 */

import type { Brief, Tone } from '../brief.js';
import type { CharBudget } from '../text/fit.js';
import type { NarrativeRole } from './narrative.js';

/**
 * The words that make a store listing sound like every other store listing.
 * Banned outright — no model output containing these is accepted.
 */
export const BANNED_WORDS = [
  'seamless',
  'seamlessly',
  'effortless',
  'effortlessly',
  'revolutionize',
  'revolutionise',
  'revolutionary',
  'unlock',
  'supercharge',
  'elevate',
  'game-changer',
  'game changer',
  'game-changing',
  'unleash',
  'empower',
  'cutting-edge',
  'next-level',
  'harness',
  'transform your',
] as const;

const BANNED_RE = new RegExp(`\\b(${BANNED_WORDS.map((w) => w.replace(/[-\s]/g, '[-\\s]')).join('|')})\\b`, 'i');

export interface CaptionRequest {
  brief: Brief;
  role: NarrativeRole;
  frameIndex: number;
  /** Hard budget derived from the layout box. */
  budget: CharBudget;
  /** What the frame's screen appears to show. */
  screenKind: string;
  /** Benefit-led or feature-led, from the chosen direction. */
  style: 'benefit-led' | 'feature-led';
  /** A feature the user named for this frame, if any. */
  feature?: string;
}

export interface CaptionOption {
  text: string;
  /** Why this option exists — shown when the user cycles options. */
  angle: string;
}

export interface CaptionProvider {
  /** Return up to `count` options. Callers validate; providers need not. */
  generate(request: CaptionRequest, count: number): Promise<CaptionOption[]>;
  readonly name: string;
}

export interface CaptionValidation {
  ok: boolean;
  problems: string[];
}

/**
 * Validate a caption against the frame's rules. Frame 1 is stricter: it is the
 * frame Play shows in search results, so it gets the tightest budget and is
 * not allowed to spend characters on the app name, which already sits above it
 * on the listing.
 */
export function validateCaption(
  text: string,
  request: CaptionRequest,
  tier: 'target' | 'hard' = 'target',
): CaptionValidation {
  const problems: string[] = [];
  const trimmed = text.trim();
  const limit = tier === 'hard' ? request.budget.hard : request.budget.target;

  if (!trimmed) problems.push('Caption is empty.');
  if (trimmed.length > limit) {
    problems.push(`Caption is ${trimmed.length} characters; the layout budget is ${limit}.`);
  }
  const banned = BANNED_RE.exec(trimmed);
  if (banned) problems.push(`Uses banned filler word "${banned[0]}".`);

  if (request.role === 'hook') {
    const appName = request.brief.appName.trim();
    if (appName && new RegExp(`\\b${escapeRegExp(appName)}\\b`, 'i').test(trimmed)) {
      problems.push('Frame 1 should not spend characters on the app name — it is already on the listing.');
    }
  }
  if (/[.!?]$/.test(trimmed) && trimmed.split(/\s+/).length <= 5) {
    problems.push('Short captions read better without terminal punctuation.');
  }
  return { ok: problems.length === 0, problems };
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Sentence case, preserving acronyms and proper nouns already capitalised. */
export function toSentenceCase(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

const FILLER = /\b(really|very|simply|just|easily|quickly|all of your|all your|the best|our|a new way to)\b/gi;

export interface CompressionResult {
  text: string;
  /** True when the result still exceeds the budget. */
  overBudget: boolean;
  /** What was done, for the resolution log. Empty when nothing was needed. */
  note: string;
}

/**
 * Shorten copy toward a budget using only edits that preserve meaning.
 *
 * It will strip filler and drop a trailing subordinate clause. It will not
 * lop words off the end — "Know what you owe before it is due" becoming "Know
 * what you owe before" is truncation wearing a different hat, and shipping
 * that would break the exact promise this product is built on. When the copy
 * cannot be shortened honestly it comes back whole and flagged, and the fit
 * solver takes it from there: a smaller size or a second line, both of which
 * keep the sentence intact.
 */
export function compress(text: string, budget: number): CompressionResult {
  const original = text.trim().replace(/\s+/g, ' ');
  if (original.length <= budget) return { text: original, overBudget: false, note: '' };

  const deflated = original.replace(FILLER, '').replace(/\s+/g, ' ').trim();
  if (deflated.length <= budget) {
    return { text: deflated, overBudget: false, note: 'filler words removed' };
  }

  const clause = deflated.split(/[,—–;:]/)[0]?.trim();
  if (clause && clause.length <= budget && clause.split(/\s+/).length >= 3) {
    return { text: clause, overBudget: false, note: 'trailing clause dropped' };
  }

  return {
    text: deflated.length < original.length ? deflated : original,
    overBudget: true,
    note: 'could not be shortened without changing its meaning',
  };
}

/**
 * Convenience wrapper for callers that only want the text. Never truncates —
 * see `compress`.
 */
export function compressToBudget(text: string, budget: number): string {
  return compress(text, budget).text;
}

/**
 * The built-in provider.
 *
 * Deterministic and dependency-free, so the engine produces a complete,
 * spec-valid set with no model call and no API key — which is what makes the
 * free tier's economics work. A model-backed provider implements the same
 * interface and is validated by the same rules.
 */
export class RuleBasedCaptionProvider implements CaptionProvider {
  readonly name = 'rule-based';

  async generate(request: CaptionRequest, count: number): Promise<CaptionOption[]> {
    const { brief, role, style, feature } = request;
    const subject = feature ?? brief.features?.[request.frameIndex - 1];
    const audience = brief.audience.trim();
    const value = brief.valueProp.trim();

    const options: CaptionOption[] = [];

    if (role === 'hook') {
      if (value) options.push({ text: value, angle: 'Your value proposition, as written' });
      if (value) options.push({ text: shorten(value), angle: 'Tightened to the core claim' });
      if (audience) {
        options.push({ text: `Built for ${audience}`, angle: 'Audience-led opening' });
      }
      options.push({ text: toneOpening(brief.tone, brief.category), angle: 'Category opening' });
    } else if (subject) {
      options.push({ text: toSentenceCase(subject), angle: 'The feature, stated plainly' });
      options.push({ text: benefitFrom(subject, style), angle: 'Framed as an outcome' });
      options.push({ text: `${toSentenceCase(subject)}, in one tap`, angle: 'Speed angle' });
    } else {
      const byKind = SCREEN_KIND_LINES[request.screenKind] ?? SCREEN_KIND_LINES.unknown!;
      options.push(...byKind.map((text) => ({ text, angle: 'Derived from the screen type' })));
    }

    return options
      .map((option) => ({ ...option, text: normalize(option.text, request) }))
      .filter((option, i, arr) => option.text.length > 0 && arr.findIndex((o) => o.text === option.text) === i)
      .slice(0, count);
  }
}

function normalize(text: string, request: CaptionRequest): string {
  let out = compressToBudget(text, request.budget.target);
  out = out.replace(BANNED_RE, '').replace(/\s+/g, ' ').trim();
  out = out.replace(/[.]$/, '');
  return toSentenceCase(out);
}

function shorten(value: string): string {
  const first = value.split(/[,—–:]/)[0]?.trim() ?? value;
  return first.replace(/^(the|a|an)\s+/i, '');
}

function benefitFrom(feature: string, style: 'benefit-led' | 'feature-led'): string {
  const clean = feature.trim().replace(/^(the|a|an)\s+/i, '');
  return style === 'benefit-led' ? `So you never lose ${clean}` : toSentenceCase(clean);
}

function toneOpening(tone: Tone, category: string): string {
  const c = category.trim().toLowerCase() || 'your work';
  switch (tone) {
    case 'confident':
      return `${toSentenceCase(c)}, handled`;
    case 'friendly':
      return `${toSentenceCase(c)} without the mess`;
    case 'precise':
      return `${toSentenceCase(c)}, to the detail`;
    case 'playful':
      return `${toSentenceCase(c)}, minus the boring bit`;
    case 'premium':
      return `${toSentenceCase(c)}, done properly`;
  }
}

const SCREEN_KIND_LINES: Record<string, string[]> = {
  list: ['Everything in one place', 'See it all at a glance'],
  detail: ['The detail when you need it', 'Every field, where you expect it'],
  onboarding: ['Set up in under a minute', 'Start in three steps'],
  empty: ['Start clean', 'Nothing to clear out'],
  settings: ['Yours to configure', 'Set it once'],
  unknown: ['Built to stay out of your way', 'Fast where it matters'],
};

export interface ResolvedCaption {
  text: string;
  options: CaptionOption[];
  provider: string;
  /** Validation problems that survived generation, after compression. */
  problems: string[];
}

/**
 * Generate, validate and pick. A caption that fails validation is compressed
 * once and re-checked; if it still fails we fall back to the rule-based
 * provider rather than shipping copy that breaks a rule we published.
 */
export async function resolveCaption(
  provider: CaptionProvider,
  request: CaptionRequest,
  optionCount = 3,
): Promise<ResolvedCaption> {
  const raw = await provider.generate(request, optionCount);
  const repaired = raw.map((option) => ({
    ...option,
    text: toSentenceCase(compress(option.text, request.budget.target).text),
  }));

  // Take the highest-preference option that fits at all, not the first one
  // that fits comfortably. Providers order options best-first, and for frame 1
  // that first option is the user's own value proposition — swapping it for a
  // generic line just because the generic line was shorter would quietly
  // discard the single most important input in the brief. If it only fits at
  // the legibility floor, the solver sets it smaller; the words survive.
  const acceptable = repaired.filter((option) => validateCaption(option.text, request, 'hard').ok);
  if (acceptable.length > 0) {
    const chosen = acceptable[0]!;
    const overTarget = chosen.text.length > request.budget.target;
    return {
      text: chosen.text,
      options: acceptable,
      provider: provider.name,
      problems: overTarget
        ? [
            `Caption runs to ${chosen.text.length} characters against a ${request.budget.target}-character target, so it is set smaller. A shorter line would read better at thumbnail size.`,
          ]
        : [],
    };
  }

  if (provider.name !== 'rule-based') {
    const fallback = await new RuleBasedCaptionProvider().generate(request, optionCount);
    const fallbackValid = fallback.filter((o) => validateCaption(o.text, request, 'hard').ok);
    if (fallbackValid.length > 0) {
      return {
        text: fallbackValid[0]!.text,
        options: fallbackValid,
        provider: 'rule-based (fallback)',
        problems: [`${provider.name} produced no caption that passed validation.`],
      };
    }
  }

  const best = [...repaired].sort((a, b) => a.text.length - b.text.length)[0] ?? {
    text: '',
    angle: 'none',
  };
  return {
    text: best.text,
    options: repaired,
    provider: provider.name,
    problems: validateCaption(best.text, request).problems,
  };
}
