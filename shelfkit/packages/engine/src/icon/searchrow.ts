/**
 * Play search-results row preview.
 *
 * Seeing your icon in the row it will actually compete in is the moment the
 * value lands — an icon judged alone always looks fine.
 *
 * Competitors are drawn as **abstract swatches** by default: their measured
 * ground color and mark structure, not their artwork. That keeps the
 * comparison honest without redistributing anyone's asset. Passing
 * `competitors: 'actual'` renders their real icons for on-screen comparison
 * only — `exportIconKit` never writes a row containing them.
 */

import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import { type RGB, isDark, mix, toHex } from '../color/core.js';
import type { FontRegistry } from '../text/font.js';
import { ICON_SPEC } from '../spec/play.js';
import type { IconSignals } from './analyze.js';
import type { IconDesign } from './generate.js';
import { renderIconPreview } from './render.js';

export type SurfaceMode = 'light' | 'dark';

export interface CompetitorRow {
  name: string;
  signals: IconSignals;
  /** Only used when rendering mode is 'actual'. */
  icon?: Buffer;
}

export interface SearchRowOptions {
  design: IconDesign;
  appName: string;
  competitors: CompetitorRow[];
  fonts: FontRegistry;
  surface?: SurfaceMode;
  /** 'abstract' (default, exportable) or 'actual' (screen preview only). */
  competitorRendering?: 'abstract' | 'actual';
  /** Where the user's app sits in the list. */
  position?: number;
}

const WIDTH = 720;
const ROW_HEIGHT = 88;
const ICON_SIZE = 56;
const PAD = 20;

const SURFACES: Record<SurfaceMode, { bg: RGB; text: RGB; muted: RGB }> = {
  light: {
    bg: { r: 255, g: 255, b: 255 },
    text: { r: 24, g: 25, b: 28 },
    muted: { r: 110, g: 114, b: 122 },
  },
  dark: {
    bg: { r: 18, g: 18, b: 18 },
    text: { r: 238, g: 239, b: 242 },
    muted: { r: 150, g: 154, b: 162 },
  },
};

/**
 * A competitor's icon reduced to what we measured: ground color, and a block
 * standing in for the mark at its real coverage. Never their artwork.
 */
function abstractSwatch(signals: IconSignals, x: number, y: number): string {
  const radius = ICON_SIZE * ICON_SPEC.displayCornerRatio;
  const inner = ICON_SIZE * Math.sqrt(Math.max(0.04, Math.min(0.7, signals.markCoverage)));
  const blocks =
    signals.markType === 'detailed' || signals.markType === 'compound'
      ? [0.55, 0.55]
      : [1];

  const parts = [
    `<rect x="${x}" y="${y}" width="${ICON_SIZE}" height="${ICON_SIZE}" rx="${radius}" fill="${toHex(signals.background)}"/>`,
  ];
  blocks.forEach((scale, i) => {
    const size = inner * scale;
    const offset = blocks.length > 1 ? (i === 0 ? -inner * 0.22 : inner * 0.22) : 0;
    parts.push(
      `<rect x="${(x + (ICON_SIZE - size) / 2 + offset).toFixed(1)}" y="${(y + (ICON_SIZE - size) / 2 + offset).toFixed(1)}" ` +
        `width="${size.toFixed(1)}" height="${size.toFixed(1)}" rx="${(size * 0.28).toFixed(1)}" ` +
        `fill="${toHex(signals.markColor)}" opacity="0.92"/>`,
    );
  });
  return parts.join('');
}

function stars(x: number, y: number, rating: number, color: RGB): string {
  const parts: string[] = [];
  for (let i = 0; i < 5; i++) {
    const filled = i < Math.round(rating);
    parts.push(
      `<circle cx="${x + i * 11}" cy="${y}" r="3.2" fill="${toHex(color)}" opacity="${filled ? 0.85 : 0.28}"/>`,
    );
  }
  return parts.join('');
}

export interface SearchRowResult {
  data: Buffer;
  /** False when actual competitor artwork was composited in. */
  exportable: boolean;
}

export async function renderSearchRow(options: SearchRowOptions): Promise<SearchRowResult> {
  const surface = SURFACES[options.surface ?? 'light'];
  const mode = options.competitorRendering ?? 'abstract';
  const position = Math.max(0, Math.min(options.position ?? 1, options.competitors.length));
  const font = options.fonts.resolve({ family: 'Grotesk', weight: 700 });
  const bodyFont = options.fonts.resolve({ family: 'Grotesk', weight: 400 });

  interface Entry {
    name: string;
    mine: boolean;
    signals?: IconSignals;
    icon?: Buffer;
  }
  const entries: Entry[] = options.competitors.map((c) => ({
    name: c.name,
    mine: false,
    signals: c.signals,
    icon: c.icon,
  }));
  entries.splice(position, 0, { name: options.appName, mine: true });

  const height = entries.length * ROW_HEIGHT + PAD;
  const parts: string[] = [
    `<rect width="${WIDTH}" height="${height}" fill="${toHex(surface.bg)}"/>`,
  ];

  const embedded: { href: string; x: number; y: number }[] = [];

  for (const [i, entry] of entries.entries()) {
    const y = PAD / 2 + i * ROW_HEIGHT;
    const iconY = y + (ROW_HEIGHT - ICON_SIZE) / 2;

    if (entry.mine) {
      // A soft plate behind the user's row so the comparison is obvious.
      parts.push(
        `<rect x="${PAD / 2}" y="${y + 2}" width="${WIDTH - PAD}" height="${ROW_HEIGHT - 4}" rx="14" ` +
          `fill="${toHex(mix(surface.bg, surface.text, 0.05))}"/>`,
      );
      const png = await renderIconPreview(options.design, ICON_SIZE * 2);
      embedded.push({
        href: `data:image/png;base64,${png.toString('base64')}`,
        x: PAD,
        y: iconY,
      });
    } else if (mode === 'actual' && entry.icon) {
      const png = await sharp(entry.icon).resize(ICON_SIZE * 2, ICON_SIZE * 2, { fit: 'cover' }).png().toBuffer();
      embedded.push({
        href: `data:image/png;base64,${png.toString('base64')}`,
        x: PAD,
        y: iconY,
      });
    } else if (entry.signals) {
      parts.push(abstractSwatch(entry.signals, PAD, iconY));
    }

    const textX = PAD + ICON_SIZE + 18;
    const nameSize = 17;
    parts.push(
      `<path d="${font.outline(entry.name, textX, y + 38, nameSize)}" fill="${toHex(surface.text)}"/>`,
    );
    const sub = entry.mine ? 'Your app' : 'Developer';
    parts.push(
      `<path d="${bodyFont.outline(sub, textX, y + 60, 13)}" fill="${toHex(surface.muted)}"/>`,
    );
    parts.push(stars(WIDTH - 150, y + 44, entry.mine ? 5 : 4, surface.muted));
    parts.push(
      `<rect x="${WIDTH - 88}" y="${y + 30}" width="60" height="28" rx="14" fill="${toHex(
        isDark(surface.bg) ? mix(surface.bg, surface.text, 0.18) : mix(surface.bg, surface.text, 0.1),
      )}"/>`,
    );
  }

  const images = embedded
    .map(
      (e) =>
        `<image x="${e.x}" y="${e.y}" width="${ICON_SIZE}" height="${ICON_SIZE}" href="${e.href}"/>`,
    )
    .join('');

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">` +
    parts.join('') +
    images +
    `</svg>`;

  const png = new Resvg(svg, { fitTo: { mode: 'width', value: WIDTH } }).render().asPng();
  return {
    data: await sharp(png).flatten({ background: toHex(surface.bg) }).png().toBuffer(),
    exportable: mode === 'abstract',
  };
}
