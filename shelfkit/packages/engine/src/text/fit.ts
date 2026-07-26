/**
 * The text-fit solver.
 *
 * Principle, stated once and enforced everywhere: fit the type to the box,
 * never the box to the type. Boxes are placed by the layout archetype and are
 * fixed. Copy adapts. A caption can shrink to the legibility floor and wrap to
 * its line allowance — and if it still does not fit, that is a reported,
 * resolvable condition, never a clipped export.
 */

import type { LoadedFont } from './font.js';
import { blockHeight, meanCharWidth, wrap } from './measure.js';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FitRequest {
  font: LoadedFont;
  text: string;
  box: Box;
  /** Preferred size in px. The solver never goes above this. */
  maxSize: number;
  /** Legibility floor in px. The solver never goes below this. */
  minSize: number;
  lineHeight: number;
  maxLines: number;
  /** Letter-spacing as a fraction of the em. Measured, not decorative. */
  tracking?: number;
}

export interface FitResult {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  /** Width of the widest line. */
  width: number;
  /** Total block height. */
  height: number;
  /** True when the text fits the box at or above the legibility floor. */
  fits: boolean;
  /** Set when the solver had to come down from maxSize. */
  reducedFrom?: number;
  /** Human-readable note for the preflight resolution log. */
  note?: string;
}

const STEP = 0.5;

/**
 * Solve for the largest size at or below `maxSize` where the text wraps within
 * the line allowance and fits the box. Descending linear search at 0.5px
 * granularity — the search space is tiny and monotonic, and a straight scan
 * avoids the off-by-one a binary search introduces at the boundary.
 */
export function fitText(req: FitRequest): FitResult {
  const { font, text, box, maxSize, minSize, lineHeight, maxLines } = req;
  const tracking = req.tracking ?? 0;

  const clean = text.trim();
  if (!clean) {
    return { lines: [], fontSize: maxSize, lineHeight, width: 0, height: 0, fits: true };
  }

  let best: FitResult | null = null;

  for (let size = maxSize; size >= minSize - 1e-9; size -= STEP) {
    const wrapped = wrap(font, clean, size, box.width, tracking);
    if (!wrapped.fits) continue;
    if (wrapped.lines.length > maxLines) continue;
    const height = blockHeight(wrapped.lines.length, size, lineHeight);
    if (height > box.height) continue;

    best = {
      lines: wrapped.lines,
      fontSize: size,
      lineHeight,
      width: wrapped.width,
      height,
      fits: true,
    };
    if (size < maxSize) {
      best.reducedFrom = maxSize;
      best.note =
        wrapped.lines.length > 1
          ? `Caption set at ${size.toFixed(1)}px across ${wrapped.lines.length} lines to fit its box.`
          : `Caption set at ${size.toFixed(1)}px to fit its box.`;
    }
    break;
  }

  if (best) return best;

  // Nothing fit above the floor. Return the floor result marked as failing so
  // preflight can decide between rewriting the copy and rebalancing the layout.
  // We never return clipped or truncated text from here.
  const wrapped = wrap(font, clean, minSize, box.width, tracking);
  return {
    lines: wrapped.lines,
    fontSize: minSize,
    lineHeight,
    width: wrapped.width,
    height: blockHeight(wrapped.lines.length, minSize, lineHeight),
    fits: false,
    reducedFrom: maxSize,
    note: `Copy does not fit its box at the ${minSize.toFixed(1)}px legibility floor (needs ${wrapped.lines.length} lines, allowance is ${maxLines}).`,
  };
}

export interface CharBudget {
  /** Characters that fit at the role's preferred size — what copy is written to. */
  target: number;
  /** Characters that still fit at the legibility floor — the solver's headroom. */
  hard: number;
}

/**
 * Compute how many characters a box can hold, at the preferred size and at the
 * floor.
 *
 * The budget is derived from the layout, and the caption generator is
 * constrained by it. That ordering is the point: copy cannot break layout,
 * because the layout decided the copy's length before a word was written.
 */
export function charBudget(
  font: LoadedFont,
  box: Box,
  targetSize: number,
  minSize: number,
  lineHeight: number,
  maxLines: number,
  tracking = 0,
): CharBudget {
  const capacity = (size: number): number => {
    const linesByHeight = Math.floor(box.height / (size * lineHeight));
    const lines = Math.max(1, Math.min(maxLines, linesByHeight));
    const perLine = box.width / meanCharWidth(font, size, tracking);
    // 0.94 accounts for the ragged right a greedy wrap leaves — budgeting to
    // the theoretical maximum would produce copy that fits only when every
    // break lands perfectly.
    return Math.floor(perLine * lines * 0.94);
  };
  return { target: capacity(targetSize), hard: capacity(minSize) };
}
