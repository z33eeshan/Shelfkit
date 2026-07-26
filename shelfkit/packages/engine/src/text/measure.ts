/** Line breaking against real font metrics. */

import type { LoadedFont } from './font.js';

export interface WrapResult {
  lines: string[];
  /** Width of the widest line, in px. */
  width: number;
  /**
   * True when every line fit inside maxWidth. False means a single unbreakable
   * token was wider than the box — the caller must shrink the size, not clip.
   */
  fits: boolean;
}

/**
 * Greedy word wrap. Greedy rather than optimal (Knuth-Plass) on purpose:
 * captions are one or two lines, where the two algorithms agree, and greedy is
 * predictable enough that a user editing a caption sees the break move where
 * they expect.
 */
export function wrap(
  font: LoadedFont,
  text: string,
  size: number,
  maxWidth: number,
  tracking = 0,
): WrapResult {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { lines: [], width: 0, fits: true };

  const lines: string[] = [];
  let current = '';
  let fits = true;

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.advance(candidate, size, tracking) <= maxWidth || current === '') {
      // A first word wider than the box still starts the line — we record the
      // overflow through `fits` and let the solver drop a size, rather than
      // hard-breaking a word and producing a nonsense hyphenless split.
      if (current === '' && font.advance(candidate, size, tracking) > maxWidth) fits = false;
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (font.advance(word, size, tracking) > maxWidth) fits = false;
    }
  }
  if (current) lines.push(current);

  const width = lines.reduce((max, line) => Math.max(max, font.advance(line, size, tracking)), 0);
  return { lines, width, fits: fits && width <= maxWidth };
}

/** Total rendered height of a wrapped block. */
export function blockHeight(lineCount: number, size: number, lineHeight: number): number {
  if (lineCount === 0) return 0;
  return size * lineHeight * lineCount;
}

/**
 * Mean advance per character for a font at a given size, weighted by English
 * letter frequency. Used to turn a text box into a character budget without
 * having to know the copy in advance — which is exactly what caption
 * generation needs (F6).
 */
const FREQUENCY_SAMPLE =
  'etaoinsrhldcumfpgwybvkxjqz ETAOINSRHLDCUMFPGWYBVKXJQZ' +
  'etaoinsrhldcuetaoinsrhldcuetaoinsrh ';

export function meanCharWidth(font: LoadedFont, size: number, tracking = 0): number {
  return font.advance(FREQUENCY_SAMPLE, size, tracking) / FREQUENCY_SAMPLE.length;
}
