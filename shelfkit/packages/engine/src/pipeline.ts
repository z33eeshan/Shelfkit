/**
 * The pipeline: brief + screens + direction → a preflighted, renderable set.
 *
 * Order matters and is enforced here. Boxes are placed, budgets are derived
 * from those boxes, copy is written to those budgets, scenes are composed, and
 * only then does preflight run. Copy never arrives before the layout that has
 * to hold it.
 */

import type { AppScreen, Brief } from './brief.js';
import type { DeviceClass } from './spec/play.js';
import type { FontRegistry } from './text/font.js';
import type { CreativeDirection } from './direction/generate.js';
import { type SequencedFrame, sequenceFrames } from './copy/narrative.js';
import {
  type CaptionProvider,
  type ResolvedCaption,
  RuleBasedCaptionProvider,
  compress,
  compressToBudget,
  resolveCaption,
  toSentenceCase,
} from './copy/captions.js';
import { composeScene, planFrame } from './layout/solve.js';
import type { Scene } from './layout/types.js';
import { runPreflight } from './preflight/run.js';
import type { PreflightReport } from './preflight/types.js';
import type { FrameOneSubject } from './variants/matrix.js';

export interface FrameOutput {
  frame: SequencedFrame;
  scene: Scene;
  caption: ResolvedCaption;
  /** The budget the caption was written to — surfaced in the editor. */
  budget: { target: number; hard: number };
}

export interface BuildSetOptions {
  brief: Brief;
  screens: AppScreen[];
  direction: CreativeDirection;
  device: DeviceClass;
  fonts: FontRegistry;
  captionProvider?: CaptionProvider;
  maxFrames?: number;
  frameOneSubject?: FrameOneSubject;
  /** Captions the user has already edited, keyed by frame index. */
  captionOverrides?: Record<number, string>;
}

export interface BuiltSet {
  frames: FrameOutput[];
  scenes: Scene[];
  preflight: PreflightReport;
  /** Notes worth showing the user that are not preflight failures. */
  notes: string[];
}

export async function buildSet(options: BuildSetOptions): Promise<BuiltSet> {
  const {
    brief,
    screens,
    direction,
    device,
    fonts,
    captionProvider = new RuleBasedCaptionProvider(),
    frameOneSubject = 'hero-screen',
  } = options;

  if (screens.length === 0) throw new Error('buildSet needs at least one app screen.');

  const notes: string[] = [];
  const sequence = sequenceFrames(screens, { maxFrames: options.maxFrames ?? 6 });
  const frames: FrameOutput[] = [];

  for (const frame of sequence) {
    const plan = planFrame({ frame, direction, device, fonts });

    const override = options.captionOverrides?.[frame.index];
    let caption: ResolvedCaption;

    if (override !== undefined) {
      // An edited caption goes through the same budget as a generated one, but
      // the user's words are never cut down to reach it. If it will not fit,
      // we say so and let the solver set it smaller — their sentence survives.
      const result = compress(override, plan.captionBudget.hard);
      const fitted = toSentenceCase(result.text);
      if (result.overBudget) {
        notes.push(
          `Frame ${frame.index}: your caption is ${fitted.length} characters against a ${plan.captionBudget.hard}-character box, so it will be set smaller. Shortening it would read better.`,
        );
      } else if (result.note) {
        notes.push(`Frame ${frame.index}: caption ${result.note} to fit its box.`);
      }
      caption = { text: fitted, options: [], provider: 'user', problems: [] };
    } else {
      caption = await resolveCaption(captionProvider, {
        brief,
        role: frame.role,
        frameIndex: frame.index,
        budget: plan.captionBudget,
        screenKind: frame.screen.kind,
        style: direction.captionStyle,
      });
      caption.problems.forEach((p) => notes.push(`Frame ${frame.index}: ${p}`));
    }

    const support = supportLineFor(
      frame,
      brief,
      frameOneSubject,
      plan.supportBudget?.target,
      caption.text,
      notes,
    );
    const scene = composeScene(plan, { caption: caption.text, support }, fonts);

    frames.push({
      frame,
      scene,
      caption,
      budget: { target: plan.captionBudget.target, hard: plan.captionBudget.hard },
    });
  }

  const scenes = frames.map((f) => f.scene);
  const preflight = runPreflight({
    scenes,
    device,
    fonts,
    // The renderer guarantees these; check 13 asserts them rather than trusting.
    target: { format: 'png24', hasAlpha: false, colorProfile: 'srgb' },
  });

  return { frames, scenes, preflight, notes };
}

/**
 * The second line under a caption, where the layout has room for one.
 *
 * It has to say something the caption does not. A support line that restates
 * the caption is worse than no support line — it reads as a rendering bug to
 * anyone looking at the frame, so a candidate that duplicates the caption is
 * dropped rather than shipped.
 */
function supportLineFor(
  frame: SequencedFrame,
  brief: Brief,
  frameOneSubject: FrameOneSubject,
  budget: number | undefined,
  captionText: string,
  notes: string[],
): string | undefined {
  if (!budget) return undefined;

  const distinct = (candidate: string | undefined): string | undefined => {
    if (!candidate) return undefined;
    const line = compressToBudget(candidate, budget);
    const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!line || normalize(line) === normalize(captionText)) return undefined;
    return line;
  };

  if (frame.index === 1) {
    if (frameOneSubject === 'social-proof') {
      if (!brief.socialProof) {
        // We will not manufacture a rating. A fabricated trust claim is the one
        // kind of output that can hurt the user after it ships.
        notes.push(
          'Frame 1 social-proof variant needs a real rating or review line in the brief. Falling back to the benefit statement.',
        );
      } else {
        return distinct(brief.socialProof);
      }
    }
    if (frameOneSubject === 'benefit-statement' && brief.valueProp) {
      return distinct(brief.valueProp) ?? distinct(brief.audience ? `For ${brief.audience}` : undefined);
    }
    return distinct(brief.audience ? `For ${brief.audience}` : undefined);
  }

  return distinct(brief.features?.[frame.index - 1]);
}
