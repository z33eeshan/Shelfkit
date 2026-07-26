/**
 * Palette extraction from raster images.
 *
 * Used twice: on the user's own app screens (F2 — the listing should look like
 * the app) and on competitor screenshots (F3 — the category palette strip).
 * Both need the same thing: a small, stable, ranked set of colors, not a
 * histogram dump.
 */

import sharp from 'sharp';
import { type RGB, luminance, rgbToHsl, toHex, contrastRatio, isDark } from './core.js';

export interface PaletteEntry {
  color: RGB;
  hex: string;
  /** Fraction of sampled pixels this cluster owns, 0..1. */
  share: number;
  saturation: number;
  luminance: number;
}

export interface Palette {
  /** Ranked by pixel share, most dominant first. */
  entries: PaletteEntry[];
  /** The color a layout should use as canvas fill. */
  background: RGB;
  /** The most usable accent — high saturation with a meaningful share. */
  accent: RGB;
  /** Whether the source reads as a dark-background design. */
  darkFamily: boolean;
}

/** How far apart two colors must be to count as different clusters. */
const MERGE_DISTANCE = 46;

function distance(a: RGB, b: RGB): number {
  // Weighted Euclidean; green is weighted up because the eye resolves it best.
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(2 * dr * dr + 4 * dg * dg + 3 * db * db) / 3;
}

/**
 * Decode an image to a compact pixel sample. Downsampling to 96px does the
 * heavy lifting: it averages away compression noise and single-pixel outliers
 * before we ever count anything.
 */
export async function samplePixels(image: Buffer, edge = 96): Promise<RGB[]> {
  const { data, info } = await sharp(image)
    .resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels: RGB[] = [];
  for (let i = 0; i + 2 < data.length; i += info.channels) {
    pixels.push({ r: data[i]!, g: data[i + 1]!, b: data[i + 2]! });
  }
  return pixels;
}

/** Cluster sampled pixels into a ranked palette. */
export function quantize(pixels: RGB[], maxEntries = 6): PaletteEntry[] {
  if (pixels.length === 0) return [];

  // Coarse bucketing first — 5 bits per channel keeps clustering cheap and
  // deterministic, which matters because the same upload must always produce
  // the same palette.
  const buckets = new Map<number, { sum: RGB; count: number }>();
  for (const p of pixels) {
    const key = ((p.r >> 3) << 10) | ((p.g >> 3) << 5) | (p.b >> 3);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.sum.r += p.r;
      bucket.sum.g += p.g;
      bucket.sum.b += p.b;
      bucket.count++;
    } else {
      buckets.set(key, { sum: { ...p }, count: 1 });
    }
  }

  const centroids = [...buckets.values()]
    .map((b) => ({
      color: { r: b.sum.r / b.count, g: b.sum.g / b.count, b: b.sum.b / b.count },
      count: b.count,
    }))
    .sort((a, b) => b.count - a.count);

  // Merge perceptually-adjacent buckets into clusters.
  const clusters: { color: RGB; count: number }[] = [];
  for (const c of centroids) {
    const near = clusters.find((cl) => distance(cl.color, c.color) < MERGE_DISTANCE);
    if (near) {
      const total = near.count + c.count;
      near.color = {
        r: (near.color.r * near.count + c.color.r * c.count) / total,
        g: (near.color.g * near.count + c.color.g * c.count) / total,
        b: (near.color.b * near.count + c.color.b * c.count) / total,
      };
      near.count = total;
    } else {
      clusters.push({ color: { ...c.color }, count: c.count });
    }
  }

  clusters.sort((a, b) => b.count - a.count);
  const total = pixels.length;
  return clusters.slice(0, maxEntries).map((c) => {
    const color = { r: Math.round(c.color.r), g: Math.round(c.color.g), b: Math.round(c.color.b) };
    return {
      color,
      hex: toHex(color),
      share: c.count / total,
      saturation: rgbToHsl(color).s,
      luminance: luminance(color),
    };
  });
}

/**
 * Choose the accent: the entry that is both saturated enough to read as a
 * brand color and present enough to be intentional. Falls back to the
 * highest-contrast entry against the background when a design is fully
 * desaturated.
 */
function chooseAccent(entries: PaletteEntry[], background: RGB): RGB {
  const candidates = entries.filter((e) => e.saturation > 0.25 && e.share > 0.01);
  if (candidates.length > 0) {
    return candidates.sort((a, b) => b.saturation * Math.sqrt(b.share) - a.saturation * Math.sqrt(a.share))[0]!
      .color;
  }
  const byContrast = [...entries].sort(
    (a, b) => contrastRatio(b.color, background) - contrastRatio(a.color, background),
  );
  return byContrast[0]?.color ?? { r: 90, g: 90, b: 96 };
}

export function paletteFromEntries(entries: PaletteEntry[]): Palette {
  const background = entries[0]?.color ?? { r: 255, g: 255, b: 255 };
  return {
    entries,
    background,
    accent: chooseAccent(entries, background),
    darkFamily: isDark(background),
  };
}

export async function extractPalette(image: Buffer, maxEntries = 6): Promise<Palette> {
  const pixels = await samplePixels(image);
  return paletteFromEntries(quantize(pixels, maxEntries));
}

/** Merge palettes from several images into one — the category palette strip. */
export async function extractCombinedPalette(images: Buffer[], maxEntries = 6): Promise<Palette> {
  const all: RGB[] = [];
  for (const img of images) {
    all.push(...(await samplePixels(img, 64)));
  }
  return paletteFromEntries(quantize(all, maxEntries));
}
