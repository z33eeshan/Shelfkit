/**
 * Font loading, metrics and glyph coverage.
 *
 * Everything the composition layer knows about type comes from real font
 * tables, not from estimates. That is what makes the text-fit solver exact and
 * what lets preflight check 6 prove — rather than hope — that every glyph in
 * an exported caption exists in the font we are about to draw with.
 */

import fs from 'node:fs';
import path from 'node:path';
import opentype from 'opentype.js';

export type FontWeight = 400 | 500 | 600 | 700 | 900;
export type FontStyle = 'normal' | 'italic';

export interface FontFace {
  family: string;
  weight: FontWeight;
  style: FontStyle;
  /** Absolute path to a .ttf/.otf file. */
  path: string;
  /** Broad classification, used by direction generation to pair type. */
  category: 'sans' | 'serif' | 'mono';
  /**
   * Scripts this face covers. Localisation (F13) uses this to pick a face that
   * can actually render the target language before it wastes a render.
   */
  scripts: string[];
}

export interface FontSpec {
  family: string;
  weight?: FontWeight;
  style?: FontStyle;
}

export class LoadedFont {
  readonly face: FontFace;
  private readonly font: opentype.Font;
  private readonly advanceCache = new Map<string, number>();
  private readonly coverageCache = new Map<number, boolean>();

  constructor(face: FontFace, font: opentype.Font) {
    this.face = face;
    this.font = font;
  }

  get unitsPerEm(): number {
    return this.font.unitsPerEm;
  }

  /** Ascender in em units (positive). */
  get ascender(): number {
    return this.font.ascender / this.font.unitsPerEm;
  }

  /** Descender in em units (negative). */
  get descender(): number {
    return this.font.descender / this.font.unitsPerEm;
  }

  /**
   * Horizontal advance of `text` at `size` px, kerning applied.
   *
   * `tracking` is letter-spacing as a fraction of the em. It belongs in
   * measurement rather than being a render-time flourish: a direction that
   * tracks its captions out must be measured with that tracking, or the solver
   * would approve a line the renderer then overruns.
   */
  advance(text: string, size: number, tracking = 0): number {
    const key = `${size}|${tracking}|${text}`;
    const cached = this.advanceCache.get(key);
    if (cached !== undefined) return cached;
    const base = this.font.getAdvanceWidth(text, size, { kerning: tracking === 0 });
    const gaps = Math.max(0, [...text].length - 1);
    const width = base + tracking * size * gaps;
    this.advanceCache.set(key, width);
    return width;
  }

  /** True when the font has a real glyph for this code point. */
  hasGlyph(codePoint: number): boolean {
    const cached = this.coverageCache.get(codePoint);
    if (cached !== undefined) return cached;
    // Glyph index 0 is .notdef — the empty box a renderer draws when it has
    // nothing. Anything mapping to it would ship as a visible defect.
    const covered = this.font.charToGlyphIndex(String.fromCodePoint(codePoint)) !== 0;
    this.coverageCache.set(codePoint, covered);
    return covered;
  }

  /**
   * Code points in `text` this font cannot draw. Whitespace is excluded — it
   * has no visible failure mode.
   */
  missingGlyphs(text: string): string[] {
    const missing = new Set<string>();
    for (const ch of text) {
      if (/\s/.test(ch)) continue;
      const cp = ch.codePointAt(0);
      if (cp === undefined) continue;
      if (!this.hasGlyph(cp)) missing.add(ch);
    }
    return [...missing];
  }

  /**
   * Outline `text` as SVG path data.
   *
   * Outlining rather than emitting a <text> element is the whole reason the
   * Render Guarantee holds: the rasterizer never resolves a font, never
   * substitutes one, and never reflows. What the solver measured is exactly
   * what gets drawn.
   */
  outline(text: string, x: number, y: number, size: number, tracking = 0): string {
    if (tracking === 0) {
      return this.font.getPath(text, x, y, size, { kerning: true }).toPathData(2);
    }
    // With tracking, glyphs are placed individually at the same advances the
    // measurement used, so the two can never disagree.
    const parts: string[] = [];
    let cursor = x;
    for (const ch of text) {
      parts.push(this.font.getPath(ch, cursor, y, size, { kerning: false }).toPathData(2));
      cursor += this.font.getAdvanceWidth(ch, size, { kerning: false }) + tracking * size;
    }
    return parts.join(' ');
  }
}

const cache = new Map<string, LoadedFont>();

export function loadFont(face: FontFace): LoadedFont {
  const existing = cache.get(face.path);
  if (existing) return existing;
  if (!fs.existsSync(face.path)) {
    throw new Error(`Font file missing: ${face.path} (${face.family} ${face.weight})`);
  }
  const buf = fs.readFileSync(face.path);
  const parsed = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const loaded = new LoadedFont(face, parsed);
  cache.set(face.path, loaded);
  return loaded;
}

export class FontRegistry {
  private readonly faces: FontFace[] = [];

  register(face: FontFace): this {
    this.faces.push(face);
    return this;
  }

  registerAll(faces: FontFace[]): this {
    for (const f of faces) this.register(f);
    return this;
  }

  families(): string[] {
    return [...new Set(this.faces.map((f) => f.family))];
  }

  facesFor(family: string): FontFace[] {
    return this.faces.filter((f) => f.family === family);
  }

  /**
   * Resolve a spec to a concrete face. Weight falls back to the nearest
   * available rather than to a different family — a heavier-than-asked-for
   * weight is a small compromise, a different typeface is a visible one.
   */
  resolve(spec: FontSpec): LoadedFont {
    const style = spec.style ?? 'normal';
    const weight = spec.weight ?? 400;
    const family = this.faces.some((f) => f.family === spec.family)
      ? spec.family
      : (this.faces[0]?.family ?? spec.family);

    const candidates = this.faces.filter((f) => f.family === family && f.style === style);
    const pool = candidates.length > 0 ? candidates : this.faces.filter((f) => f.family === family);
    if (pool.length === 0) throw new Error(`No font registered for family "${spec.family}"`);

    const best = pool.reduce((a, b) =>
      Math.abs(a.weight - weight) <= Math.abs(b.weight - weight) ? a : b,
    );
    return loadFont(best);
  }

  /** Faces that claim coverage of a script — the first filter for F13. */
  forScript(script: string): FontFace[] {
    return this.faces.filter((f) => f.scripts.includes(script));
  }
}

/**
 * Candidate faces, in preference order per platform.
 *
 * Each logical family lists several concrete files because the engine must run
 * on whatever machine a user has, not only on the image it was built on. An
 * earlier version hardcoded Linux paths, which meant `defaultRegistry()` threw
 * on every Windows and macOS machine and took most of the test suite with it.
 *
 * Nothing outside this constant assumes these family names or these files. A
 * production deployment replaces the whole list with licensed faces it ships
 * itself, which is the only way to guarantee identical output across machines.
 */
interface FaceCandidate extends Omit<FontFace, 'path'> {
  /** Absolute paths to try, best first. */
  paths: string[];
}

const FACE_CANDIDATES: FaceCandidate[] = [
  {
    family: 'Grotesk',
    weight: 400,
    style: 'normal',
    category: 'sans',
    scripts: ['latin', 'cyrillic', 'greek'],
    paths: [
      '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
      'C:/Windows/Fonts/arial.ttf',
      'C:/Windows/Fonts/segoeui.ttf',
      '/System/Library/Fonts/Supplemental/Arial.ttf',
      '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    ],
  },
  {
    family: 'Grotesk',
    weight: 700,
    style: 'normal',
    category: 'sans',
    scripts: ['latin', 'cyrillic', 'greek'],
    paths: [
      '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
      'C:/Windows/Fonts/arialbd.ttf',
      'C:/Windows/Fonts/segoeuib.ttf',
      '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
    ],
  },
  {
    family: 'Editorial',
    weight: 400,
    style: 'normal',
    category: 'serif',
    scripts: ['latin', 'cyrillic', 'greek'],
    paths: [
      '/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf',
      'C:/Windows/Fonts/times.ttf',
      'C:/Windows/Fonts/georgia.ttf',
      '/System/Library/Fonts/Supplemental/Times New Roman.ttf',
      '/System/Library/Fonts/Supplemental/Georgia.ttf',
    ],
  },
  {
    family: 'Editorial',
    weight: 700,
    style: 'normal',
    category: 'serif',
    scripts: ['latin', 'cyrillic', 'greek'],
    paths: [
      '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
      'C:/Windows/Fonts/timesbd.ttf',
      'C:/Windows/Fonts/georgiab.ttf',
      '/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf',
      '/System/Library/Fonts/Supplemental/Georgia Bold.ttf',
    ],
  },
  {
    family: 'Neutral',
    weight: 400,
    style: 'normal',
    category: 'sans',
    scripts: ['latin', 'cyrillic', 'greek'],
    paths: [
      '/usr/share/fonts/truetype/freefont/FreeSans.ttf',
      'C:/Windows/Fonts/verdana.ttf',
      'C:/Windows/Fonts/tahoma.ttf',
      '/System/Library/Fonts/Supplemental/Verdana.ttf',
    ],
  },
  {
    family: 'Neutral',
    weight: 700,
    style: 'normal',
    category: 'sans',
    scripts: ['latin', 'cyrillic', 'greek'],
    paths: [
      '/usr/share/fonts/truetype/freefont/FreeSansBold.ttf',
      'C:/Windows/Fonts/verdanab.ttf',
      'C:/Windows/Fonts/tahomabd.ttf',
      '/System/Library/Fonts/Supplemental/Verdana Bold.ttf',
    ],
  },
  {
    family: 'CJK',
    weight: 400,
    style: 'normal',
    category: 'sans',
    scripts: ['latin', 'han', 'kana', 'hangul'],
    // Single-file .otf/.ttf only. opentype.js cannot parse .ttc collections,
    // which rules out most of the CJK faces Windows and macOS ship — so CJK
    // coverage is genuinely optional here, and callers must handle its absence
    // rather than assume it.
    paths: [
      '/usr/share/fonts/opentype/unifont/unifont_jp.otf',
      '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
      '/usr/share/fonts/truetype/unifont/unifont.ttf',
    ],
  },
];

/**
 * Extra font directories to scan, as a path-separated list. An escape hatch for
 * machines whose fonts live somewhere this list does not know about.
 */
export const FONT_PATH_ENV = 'SHELFKIT_FONT_PATHS';

function envCandidates(candidate: FaceCandidate): string[] {
  const raw = process.env[FONT_PATH_ENV];
  if (!raw) return [];
  const dirs = raw.split(path.delimiter).filter(Boolean);
  const names = candidate.paths.map((p) => path.basename(p));
  return dirs.flatMap((dir) => names.map((name) => path.join(dir, name)));
}

/**
 * True when the face exists, parses, and can actually be measured and
 * outlined.
 *
 * Parsing is not enough. Some fonts parse cleanly and then throw during
 * shaping on a GSUB lookup this parser does not implement — a failure that
 * would otherwise surface halfway through a render, after the user has done
 * all the work. Probing with real text is the only honest check.
 */
export function isFaceUsable(face: FontFace): boolean {
  if (!fs.existsSync(face.path)) return false;
  try {
    const font = loadFont(face);
    const sample = 'Handgloves 0123';
    if (!(font.advance(sample, 64) > 0)) return false;
    return font.outline(sample, 0, 64, 64).length > 0;
  } catch {
    return false;
  }
}

/**
 * Resolve each candidate to the first file on this machine that actually loads.
 * Probing beats existence-checking: some fonts parse and then throw during
 * shaping, and a face that fails mid-render is worse than one never offered.
 */
export function discoverFaces(): FontFace[] {
  const found: FontFace[] = [];
  for (const candidate of FACE_CANDIDATES) {
    const { paths, ...rest } = candidate;
    for (const filePath of [...envCandidates(candidate), ...paths]) {
      // Store the platform's canonical form. The candidate list is written with
      // forward slashes so it stays readable, but Windows resolves those to
      // backslashes — leaving both spellings in play makes any later path
      // comparison quietly unreliable.
      const face: FontFace = { ...rest, path: path.normalize(filePath) };
      if (isFaceUsable(face)) {
        found.push(face);
        break;
      }
    }
  }
  return found;
}

export function defaultRegistry(): FontRegistry {
  const registry = new FontRegistry();
  // Probe rather than assume. Registering a face we cannot load would push the
  // failure to export time, which is the one place it must never happen.
  registry.registerAll(discoverFaces());
  if (registry.families().length === 0) {
    throw new Error(
      'No usable fonts found on this system. Set ' +
        FONT_PATH_ENV +
        ' to a directory containing TrueType/OpenType fonts, or build a FontRegistry and register faces explicitly.',
    );
  }
  return registry;
}
