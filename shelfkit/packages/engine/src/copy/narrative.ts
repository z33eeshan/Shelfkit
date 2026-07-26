/**
 * Narrative sequencing (F5).
 *
 * A screenshot set is a sequence, not a pile. Frame 1 shows in Play search
 * results and frames 1-3 carry roughly 70% of the conversion weight, so the
 * order is a decision the product makes and marks, rather than leaving to
 * upload order.
 */

import type { AppScreen, ScreenKind } from '../brief.js';

export type NarrativeRole = 'hook' | 'proof' | 'differentiator' | 'depth' | 'close';

export interface SequencedFrame {
  index: number;
  role: NarrativeRole;
  /** Frames 1-3 get the high-impact marker in the UI. */
  highImpact: boolean;
  screen: AppScreen;
  /** Second screen for multi-device archetypes. */
  secondaryScreen: AppScreen | null;
  /** What this frame has to accomplish, shown next to it in the editor. */
  intent: string;
}

const ROLE_INTENT: Record<NarrativeRole, string> = {
  hook: 'The single strongest benefit. Shortest caption in the set — it has to read at thumbnail size.',
  proof: 'The feature that makes the hook credible.',
  differentiator: 'The thing only this app does.',
  depth: 'A supporting feature. Lighter caption weight than the frames above it.',
  close: 'Trust — social proof, privacy, or the reason to install now.',
};

/**
 * Screens that make a better opening frame. An onboarding or empty state is
 * the worst possible frame 1: it shows the app with nothing in it.
 */
const HOOK_PREFERENCE: Record<ScreenKind, number> = {
  list: 3,
  detail: 3,
  onboarding: 1,
  settings: 0,
  empty: 0,
  unknown: 2,
};

function roleFor(index: number, total: number): NarrativeRole {
  if (index === 0) return 'hook';
  if (index === 1) return 'proof';
  if (index === 2 && total >= 4) return 'differentiator';
  if (index >= total - 1 && total >= 7) return 'close';
  return 'depth';
}

export interface SequenceOptions {
  /** Cap the set. Play accepts 8 per form factor; 5-8 is the useful range. */
  maxFrames?: number;
  /** Preserve the user's upload order instead of re-ranking for the hook. */
  preserveOrder?: boolean;
}

export function sequenceFrames(screens: AppScreen[], options: SequenceOptions = {}): SequencedFrame[] {
  if (screens.length === 0) return [];
  const max = Math.min(options.maxFrames ?? 8, 8);

  let ordered = [...screens];
  if (!options.preserveOrder) {
    // Only the opening frame is re-ranked. Reordering the whole set would
    // scramble a sequence the user may have arranged deliberately; promoting a
    // strong hook is the one intervention worth making unasked.
    const bestHook = ordered.reduce((best, screen) =>
      HOOK_PREFERENCE[screen.kind] > HOOK_PREFERENCE[best.kind] ? screen : best,
    );
    ordered = [bestHook, ...ordered.filter((s) => s.id !== bestHook.id)];
  }

  const selected = ordered.slice(0, max);
  return selected.map((screen, i) => {
    const role = roleFor(i, selected.length);
    return {
      index: i + 1,
      role,
      highImpact: i < 3,
      screen,
      secondaryScreen: selected[(i + 1) % selected.length] ?? null,
      intent: ROLE_INTENT[role],
    };
  });
}

/** Caption weight falls off through the depth frames — see F5. */
export function captionEmphasis(role: NarrativeRole, index: number): number {
  switch (role) {
    case 'hook':
      return 1;
    case 'proof':
      return 0.92;
    case 'differentiator':
      return 0.88;
    case 'close':
      return 0.86;
    case 'depth':
      return Math.max(0.78, 0.9 - index * 0.02);
  }
}
