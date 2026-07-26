import { describe, expect, it } from 'vitest';
import {
  BANNED_WORDS,
  type CaptionRequest,
  RuleBasedCaptionProvider,
  compress,
  resolveCaption,
  validateCaption,
} from '../src/copy/captions.js';
import { withBriefDefaults } from '../src/brief.js';
import { sequenceFrames } from '../src/copy/narrative.js';
import type { AppScreen } from '../src/brief.js';

const brief = withBriefDefaults({
  appName: 'Ledgerly',
  category: 'finance',
  valueProp: 'Know what you owe before it is due',
  audience: 'solo accountants',
  tone: 'precise',
});

function request(overrides: Partial<CaptionRequest> = {}): CaptionRequest {
  return {
    brief,
    role: 'hook',
    frameIndex: 1,
    budget: { target: 32, hard: 56 },
    screenKind: 'list',
    style: 'benefit-led',
    ...overrides,
  };
}

describe('compression', () => {
  it('leaves copy alone when it already fits', () => {
    const result = compress('Filed before the deadline', 40);
    expect(result.text).toBe('Filed before the deadline');
    expect(result.overBudget).toBe(false);
  });

  it('removes filler before anything else', () => {
    const result = compress('Simply reconcile all your accounts', 26);
    expect(result.overBudget).toBe(false);
    expect(result.text.toLowerCase()).not.toContain('simply');
  });

  it('drops a trailing clause rather than trailing words', () => {
    const result = compress('Reconcile in a single pass, every single month of the year', 30);
    expect(result.text).toBe('Reconcile in a single pass');
  });

  // The regression that matters most: "Know what you owe before it is due"
  // must never come back as "Know what you owe before".
  it('never truncates mid-sentence to reach a budget', () => {
    const original = 'Know what you owe before it is due';
    const result = compress(original, 24);
    expect(result.overBudget).toBe(true);
    expect(result.text).toBe(original);
  });
});

describe('caption validation', () => {
  it('rejects the vocabulary that makes a listing sound machine-written', () => {
    for (const word of BANNED_WORDS.slice(0, 6)) {
      const verdict = validateCaption(`A ${word} way to file`, request({ budget: { target: 80, hard: 90 } }));
      expect(verdict.ok, `"${word}" should be rejected`).toBe(false);
    }
  });

  it('keeps the app name out of frame 1', () => {
    const verdict = validateCaption('Ledgerly keeps you on time', request());
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(' ')).toMatch(/app name/i);
  });

  it('allows the app name on later frames', () => {
    const verdict = validateCaption('Ledgerly keeps you on time', request({ role: 'proof', frameIndex: 2 }));
    expect(verdict.ok).toBe(true);
  });

  it('enforces the layout-derived budget', () => {
    const verdict = validateCaption('x'.repeat(40), request({ budget: { target: 32, hard: 56 } }));
    expect(verdict.ok).toBe(false);
  });
});

describe('caption resolution', () => {
  const provider = new RuleBasedCaptionProvider();

  it('keeps the value proposition on frame 1 even when it exceeds the target', async () => {
    // The whole point of asking for a value prop up front is that it becomes
    // frame 1. A shorter generic line must not quietly win.
    const resolved = await resolveCaption(provider, request({ budget: { target: 26, hard: 60 } }));
    expect(resolved.text).toBe('Know what you owe before it is due');
    expect(resolved.problems.join(' ')).toMatch(/set smaller/);
  });

  it('produces copy inside the budget when the budget allows it', async () => {
    const resolved = await resolveCaption(provider, request({ budget: { target: 40, hard: 60 } }));
    expect(resolved.text.length).toBeLessThanOrEqual(40);
    expect(resolved.problems).toEqual([]);
  });

  it('never emits a banned word', async () => {
    const resolved = await resolveCaption(
      provider,
      request({ role: 'proof', frameIndex: 2, budget: { target: 48, hard: 70 } }),
    );
    const banned = BANNED_WORDS.some((w) => resolved.text.toLowerCase().includes(w));
    expect(banned).toBe(false);
  });
});

describe('narrative sequencing', () => {
  const screen = (id: string, kind: AppScreen['kind']): AppScreen => ({
    id,
    data: Buffer.alloc(0),
    width: 1170,
    height: 2532,
    kind,
    lowResolution: false,
    statusBarHeight: null,
  });

  it('does not open on an empty state', () => {
    const frames = sequenceFrames([screen('a', 'empty'), screen('b', 'list')]);
    expect(frames[0]!.screen.id).toBe('b');
  });

  it('marks the first three frames as high impact', () => {
    const frames = sequenceFrames([
      screen('a', 'list'),
      screen('b', 'detail'),
      screen('c', 'settings'),
      screen('d', 'detail'),
    ]);
    expect(frames.map((f) => f.highImpact)).toEqual([true, true, true, false]);
  });

  it('caps the set at Play\'s per-form-factor limit', () => {
    const many = Array.from({ length: 12 }, (_, i) => screen(`s${i}`, 'list'));
    expect(sequenceFrames(many, { maxFrames: 12 }).length).toBe(8);
  });

  it('assigns the hook role to frame 1', () => {
    const frames = sequenceFrames([screen('a', 'list'), screen('b', 'detail')]);
    expect(frames[0]!.role).toBe('hook');
  });
});
