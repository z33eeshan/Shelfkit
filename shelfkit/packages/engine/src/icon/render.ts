/**
 * Icon rendering.
 *
 * Three assets come out of one design, and they are genuinely different
 * shapes rather than the same PNG resized:
 *
 * - The **store icon** is a full-bleed 512 square. Play applies its own corner
 *   rounding, so baking corners in produces dark notches inside Play's mask —
 *   a mistake that survives all the way to the listing.
 * - The **adaptive layers** are a 108dp foreground and background, with the
 *   mark scaled to sit comfortably inside the 66dp circle every launcher
 *   guarantees is visible.
 * - The **legacy density set** is pre-rounded, because nothing masks it.
 */

import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import { toHex } from '../color/core.js';
import type { Fill } from '../layout/types.js';
import { ICON_SPEC } from '../spec/play.js';
import { ICON_GRID } from './motifs.js';
import type { IconDesign } from './generate.js';

/**
 * How much the mark shrinks for the adaptive foreground. The store icon shows
 * the mark on a full square; the adaptive layer shows it inside a mask, where
 * the same proportion reads as crowded.
 */
export const ADAPTIVE_MARK_SCALE = 0.78;

function fillDef(fill: Fill, id: string): { attr: string; def: string } {
  if (fill.type === 'solid') return { attr: toHex(fill.color), def: '' };
  const rad = ((fill.angle - 90) * Math.PI) / 180;
  const x1 = 50 - Math.cos(rad) * 50;
  const y1 = 50 - Math.sin(rad) * 50;
  const x2 = 50 + Math.cos(rad) * 50;
  const y2 = 50 + Math.sin(rad) * 50;
  return {
    attr: `url(#${id})`,
    def:
      `<linearGradient id="${id}" x1="${x1.toFixed(2)}%" y1="${y1.toFixed(2)}%" x2="${x2.toFixed(2)}%" y2="${y2.toFixed(2)}%">` +
      `<stop offset="0%" stop-color="${toHex(fill.from)}"/>` +
      `<stop offset="100%" stop-color="${toHex(fill.to)}"/></linearGradient>`,
  };
}

function markSvg(design: IconDesign, scale: number): string {
  const c = ICON_GRID / 2;
  const parts = design.motif.paths.map((p) =>
    p.kind === 'fill'
      ? `<path d="${p.d}" fill="${toHex(design.markColor)}"/>`
      : `<path d="${p.d}" fill="none" stroke="${toHex(design.markColor)}" stroke-width="${design.motif.strokeUnits}" stroke-linecap="round" stroke-linejoin="round"/>`,
  );
  const body = parts.join('');
  if (scale === 1) return body;
  return `<g transform="translate(${c} ${c}) scale(${scale}) translate(${-c} ${-c})">${body}</g>`;
}

export interface IconSvgOptions {
  /** Draw the ground. False produces a transparent adaptive foreground. */
  background?: boolean;
  /** Draw the mark. False produces an adaptive background layer. */
  mark?: boolean;
  /** Round the corners. Only for previews and legacy launcher icons. */
  cornerRatio?: number;
  markScale?: number;
}

export function iconToSvg(design: IconDesign, options: IconSvgOptions = {}): string {
  const withBackground = options.background ?? true;
  const withMark = options.mark ?? true;
  const markScale = options.markScale ?? 1;
  const radius = (options.cornerRatio ?? 0) * ICON_GRID;

  const { attr, def } = fillDef(design.background, 'icon-ground');
  const layers: string[] = [];

  if (withBackground) {
    layers.push(
      `<rect x="0" y="0" width="${ICON_GRID}" height="${ICON_GRID}" rx="${radius}" ry="${radius}" fill="${attr}"/>`,
    );
  }
  if (withMark) layers.push(markSvg(design, markScale));

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ICON_GRID}" height="${ICON_GRID}" ` +
    `viewBox="0 0 ${ICON_GRID} ${ICON_GRID}">` +
    (withBackground && def ? `<defs>${def}</defs>` : '') +
    layers.join('') +
    `</svg>`
  );
}

async function rasterize(svg: string, size: number, opaque: boolean): Promise<Buffer> {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  const pipeline = sharp(png).toColorspace('srgb');
  // The store icon is a 32-bit PNG: an alpha channel that is fully opaque,
  // not a missing one.
  return opaque
    ? pipeline.flatten({ background: '#ffffff' }).ensureAlpha().png({ compressionLevel: 9 }).toBuffer()
    : pipeline.png({ compressionLevel: 9 }).toBuffer();
}

/** The 512x512 asset uploaded to Play. Square, opaque, no baked corners. */
export async function renderStoreIcon(design: IconDesign): Promise<Buffer> {
  return rasterize(iconToSvg(design, { cornerRatio: 0 }), ICON_SPEC.width, true);
}

/** Render at an arbitrary size — used by the 48px legibility check. */
export async function renderIconAt(design: IconDesign, size: number): Promise<Buffer> {
  return rasterize(iconToSvg(design, { cornerRatio: 0 }), size, true);
}

/** Preview with Play's corner rounding applied, for on-screen comparison only. */
export async function renderIconPreview(design: IconDesign, size: number): Promise<Buffer> {
  return rasterize(
    iconToSvg(design, { cornerRatio: ICON_SPEC.displayCornerRatio }),
    size,
    false,
  );
}

export interface AdaptiveLayers {
  foreground: Buffer;
  background: Buffer;
  size: number;
}

export async function renderAdaptiveLayers(design: IconDesign, size = 432): Promise<AdaptiveLayers> {
  return {
    foreground: await rasterize(
      iconToSvg(design, { background: false, mark: true, markScale: ADAPTIVE_MARK_SCALE }),
      size,
      false,
    ),
    background: await rasterize(iconToSvg(design, { background: true, mark: false }), size, true),
    size,
  };
}

export interface DensityAsset {
  name: string;
  size: number;
  data: Buffer;
}

/** Legacy launcher icons. Pre-rounded, because nothing masks these. */
export async function renderDensitySet(design: IconDesign): Promise<DensityAsset[]> {
  const out: DensityAsset[] = [];
  for (const density of ICON_SPEC.densities) {
    out.push({
      name: density.name,
      size: density.size,
      data: await rasterize(
        iconToSvg(design, { cornerRatio: ICON_SPEC.displayCornerRatio }),
        density.size,
        false,
      ),
    });
  }
  return out;
}
