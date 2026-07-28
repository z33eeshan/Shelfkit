import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  FONT_PATH_ENV,
  defaultRegistry,
  discoverFaces,
  isFaceUsable,
} from '../src/text/font.js';
import { charBudget, fitText } from '../src/text/fit.js';
import { wrap } from '../src/text/measure.js';

const fonts = defaultRegistry();
const grotesk = fonts.resolve({ family: 'Grotesk', weight: 700 });

const box = { x: 0, y: 0, width: 900, height: 260 };

describe('text-fit solver', () => {
  it('fits type to the box rather than the box to the type', () => {
    const short = fitText({
      font: grotesk,
      text: 'Know what you owe',
      box,
      maxSize: 120,
      minSize: 60,
      lineHeight: 1.12,
      maxLines: 2,
    });
    expect(short.fits).toBe(true);
    expect(short.width).toBeLessThanOrEqual(box.width);
    expect(short.height).toBeLessThanOrEqual(box.height);
  });

  it('reduces size rather than overflowing when copy is long', () => {
    const long = fitText({
      font: grotesk,
      text: 'Know exactly what every client owes you before any of it is actually due',
      box,
      maxSize: 120,
      minSize: 40,
      lineHeight: 1.12,
      maxLines: 2,
    });
    expect(long.fontSize).toBeLessThan(120);
    expect(long.reducedFrom).toBe(120);
    expect(long.width).toBeLessThanOrEqual(box.width);
  });

  it('never drops words — every input word survives the solve', () => {
    const text = 'Reconcile every account in a single uninterrupted pass before the deadline';
    const result = fitText({
      font: grotesk,
      text,
      box,
      maxSize: 120,
      minSize: 30,
      lineHeight: 1.12,
      maxLines: 3,
    });
    expect(result.lines.join(' ')).toBe(text);
  });

  it('reports failure instead of clipping when nothing fits at the floor', () => {
    const tiny = { x: 0, y: 0, width: 120, height: 40 };
    const result = fitText({
      font: grotesk,
      text: 'Know what you owe before it is due',
      box: tiny,
      maxSize: 60,
      minSize: 50,
      lineHeight: 1.12,
      maxLines: 1,
    });
    expect(result.fits).toBe(false);
    expect(result.note).toBeTruthy();
    // Even on failure the copy is intact — the caller decides, we do not clip.
    expect(result.lines.join(' ')).toBe('Know what you owe before it is due');
  });

  it('respects the line allowance', () => {
    const result = fitText({
      font: grotesk,
      text: 'One two three four five six seven eight nine ten eleven twelve',
      box,
      maxSize: 90,
      minSize: 30,
      lineHeight: 1.2,
      maxLines: 2,
    });
    if (result.fits) expect(result.lines.length).toBeLessThanOrEqual(2);
  });
});

describe('letter spacing is measured, not decorative', () => {
  it('widens the measured advance', () => {
    const plain = grotesk.advance('Filed before the deadline', 80, 0);
    const tracked = grotesk.advance('Filed before the deadline', 80, 0.05);
    expect(tracked).toBeGreaterThan(plain);
  });

  it('makes lines break sooner, and both results stay inside the box', () => {
    const text = 'Reconcile in a single pass every month';
    const plain = wrap(grotesk, text, 70, 700, 0);
    const tracked = wrap(grotesk, text, 70, 700, 0.08);

    // Tracked text needs more lines, not wider ones — the widest line can even
    // be narrower, because the wrap breaks earlier.
    expect(tracked.lines.length).toBeGreaterThanOrEqual(plain.lines.length);
    expect(plain.width).toBeLessThanOrEqual(700);
    expect(tracked.width).toBeLessThanOrEqual(700);
    expect(tracked.lines.join(' ')).toBe(text);
  });
});

describe('character budget', () => {
  it('derives a budget from the box, and copy at that budget fits', () => {
    const budget = charBudget(grotesk, box, 96, 60, 1.12, 2);
    expect(budget.target).toBeGreaterThan(0);
    // The floor allows more characters than the preferred size does.
    expect(budget.hard).toBeGreaterThanOrEqual(budget.target);

    const copy = 'a'.repeat(budget.target).replace(/(.{6})/g, '$1 ').trim();
    const result = fitText({
      font: grotesk,
      text: copy,
      box,
      maxSize: 96,
      minSize: 60,
      lineHeight: 1.12,
      maxLines: 2,
    });
    expect(result.fits).toBe(true);
  });
});

describe('glyph coverage', () => {
  it('reports code points the font cannot draw', () => {
    expect(grotesk.missingGlyphs('Know what you owe')).toEqual([]);
    // The missing-CJK-glyph failure that silently ruins a localised set.
    expect(grotesk.missingGlyphs('你好').length).toBeGreaterThan(0);
  });

  // Skipped rather than failed where no CJK face exists. opentype.js cannot
  // read .ttc collections, which is the format Windows and macOS ship almost
  // all their CJK fonts in — so this coverage is genuinely optional, and a
  // red test on those machines would be reporting the platform, not a defect.
  const cjkFaces = fonts.forScript('han');
  it.skipIf(cjkFaces.length === 0)('finds a registered face that covers the script', () => {
    const font = fonts.resolve({ family: cjkFaces[0]!.family });
    expect(font.missingGlyphs('你好')).toEqual([]);
  });
});

describe('cross-platform font discovery', () => {
  // Regression: the face list once hardcoded Linux paths, so defaultRegistry()
  // threw on every Windows and macOS machine and took most of the suite with
  // it. Discovery must resolve against whatever the host actually has.
  it('resolves every face to a file that exists on this machine', () => {
    const faces = discoverFaces();
    expect(faces.length).toBeGreaterThan(0);
    for (const face of faces) {
      expect(fs.existsSync(face.path), `${face.family} ${face.weight} -> ${face.path}`).toBe(true);
    }
  });

  it('always finds at least one usable text family', () => {
    // Everything downstream degrades gracefully to a substituted family, but
    // zero families means the engine cannot render at all.
    expect(defaultRegistry().families().length).toBeGreaterThan(0);
  });

  // Regression: paths were stored exactly as written in the candidate list
  // (forward slashes), while the environment override built them with
  // path.join (backslashes on Windows). Both name the same file, so discovery
  // worked — but any comparison between them silently disagreed.
  it('stores paths in the platform canonical form', () => {
    for (const face of discoverFaces()) {
      expect(face.path, `${face.family} ${face.weight}`).toBe(path.normalize(face.path));
    }
  });

  it('only registers faces that survive a real measure-and-outline probe', () => {
    for (const face of discoverFaces()) {
      expect(isFaceUsable(face), `${face.path} registered but not usable`).toBe(true);
    }
  });

  it('lets a machine with fonts elsewhere point the engine at them', () => {
    const faces = discoverFaces();
    const sample = faces[0]!;
    const previous = process.env[FONT_PATH_ENV];
    try {
      // A directory that does not contain the expected filenames must not
      // break discovery — it falls through to the built-in candidates.
      process.env[FONT_PATH_ENV] = '/nonexistent-font-dir';
      const stillFound = discoverFaces();
      expect(stillFound.length).toBe(faces.length);

      // Pointed at a real directory, the override is preferred.
      // Compare through path.resolve on both sides: on Windows the candidate
      // list's forward slashes and path.join's backslashes name the same
      // directory, and a raw string compare would fail on separators alone.
      const dir = path.dirname(sample.path);
      process.env[FONT_PATH_ENV] = dir;
      const overridden = discoverFaces();
      expect(
        overridden.some((f) => path.resolve(f.path).startsWith(path.resolve(dir))),
      ).toBe(true);
    } finally {
      if (previous === undefined) delete process.env[FONT_PATH_ENV];
      else process.env[FONT_PATH_ENV] = previous;
    }
  });
});
