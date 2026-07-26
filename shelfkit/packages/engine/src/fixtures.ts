/**
 * Synthetic app screens and competitor frames.
 *
 * The engine has to be runnable and testable with no assets checked in, so
 * fixtures are generated rather than stored. They are crude on purpose — if
 * the layout engine only looks right over pretty screenshots, it is not doing
 * its job.
 */

import sharp from 'sharp';

export interface SyntheticScreenOptions {
  width?: number;
  height?: number;
  background?: string;
  accent?: string;
  kind?: 'list' | 'detail' | 'onboarding' | 'empty' | 'settings';
}

function rows(count: number, top: number, height: number, gap: number, fill: string, width: number): string {
  return Array.from({ length: count }, (_, i) => {
    const y = top + i * (height + gap);
    return (
      `<rect x="${width * 0.06}" y="${y}" width="${width * 0.88}" height="${height}" rx="${height * 0.18}" fill="${fill}"/>` +
      `<rect x="${width * 0.1}" y="${y + height * 0.28}" width="${width * 0.42}" height="${height * 0.16}" rx="4" fill="#ffffff" opacity="0.55"/>` +
      `<rect x="${width * 0.1}" y="${y + height * 0.54}" width="${width * 0.28}" height="${height * 0.12}" rx="4" fill="#ffffff" opacity="0.3"/>`
    );
  }).join('');
}

/** Render a plausible app screen as a PNG buffer. */
export async function syntheticScreen(options: SyntheticScreenOptions = {}): Promise<Buffer> {
  const width = options.width ?? 1170;
  const height = options.height ?? 2532;
  const bg = options.background ?? '#12131a';
  const accent = options.accent ?? '#4f7cff';
  const kind = options.kind ?? 'list';

  const parts: string[] = [
    `<rect width="${width}" height="${height}" fill="${bg}"/>`,
    // status bar band
    `<rect width="${width}" height="${height * 0.045}" fill="${bg}"/>`,
    `<rect x="${width * 0.06}" y="${height * 0.017}" width="${width * 0.12}" height="${height * 0.011}" rx="6" fill="#ffffff" opacity="0.6"/>`,
    // header
    `<rect x="${width * 0.06}" y="${height * 0.075}" width="${width * 0.5}" height="${height * 0.026}" rx="8" fill="#ffffff" opacity="0.9"/>`,
  ];

  const cardFill = '#ffffff14';
  switch (kind) {
    case 'list':
      parts.push(rows(7, height * 0.14, height * 0.085, height * 0.018, cardFill, width));
      break;
    case 'settings':
      parts.push(rows(9, height * 0.13, height * 0.06, height * 0.008, '#ffffff0a', width));
      break;
    case 'detail':
      parts.push(
        `<rect x="${width * 0.06}" y="${height * 0.14}" width="${width * 0.88}" height="${height * 0.34}" rx="28" fill="${accent}"/>`,
        rows(3, height * 0.52, height * 0.09, height * 0.02, cardFill, width),
      );
      break;
    case 'onboarding':
      parts.push(
        `<circle cx="${width / 2}" cy="${height * 0.36}" r="${width * 0.24}" fill="${accent}" opacity="0.9"/>`,
        `<rect x="${width * 0.18}" y="${height * 0.62}" width="${width * 0.64}" height="${height * 0.022}" rx="8" fill="#ffffff" opacity="0.85"/>`,
        `<rect x="${width * 0.26}" y="${height * 0.665}" width="${width * 0.48}" height="${height * 0.016}" rx="8" fill="#ffffff" opacity="0.45"/>`,
        `<rect x="${width * 0.12}" y="${height * 0.85}" width="${width * 0.76}" height="${height * 0.06}" rx="${height * 0.03}" fill="${accent}"/>`,
      );
      break;
    case 'empty':
      parts.push(
        `<circle cx="${width / 2}" cy="${height * 0.42}" r="${width * 0.13}" fill="#ffffff" opacity="0.08"/>`,
        `<rect x="${width * 0.28}" y="${height * 0.56}" width="${width * 0.44}" height="${height * 0.018}" rx="8" fill="#ffffff" opacity="0.3"/>`,
      );
      break;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${parts.join('')}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function syntheticScreenSet(): Promise<Buffer[]> {
  return Promise.all([
    syntheticScreen({ kind: 'list' }),
    syntheticScreen({ kind: 'detail' }),
    syntheticScreen({ kind: 'onboarding' }),
    syntheticScreen({ kind: 'settings' }),
    syntheticScreen({ kind: 'empty' }),
  ]);
}

export interface SyntheticCompetitorOptions {
  background?: string;
  device?: string;
  /** Where the composition places the device. */
  layout?: 'centered' | 'bleed' | 'text-below' | 'full-bleed';
  width?: number;
  height?: number;
}

/**
 * A competitor listing frame — a device on a canvas with a caption band. Used
 * to exercise the Category Map classifier end to end.
 */
export async function syntheticCompetitorFrame(
  options: SyntheticCompetitorOptions = {},
): Promise<Buffer> {
  const width = options.width ?? 1080;
  const height = options.height ?? 1920;
  const bg = options.background ?? '#0d0f14';
  const deviceFill = options.device ?? '#2b3550';
  const layout = options.layout ?? 'centered';

  const caption = (y: number) =>
    `<rect x="${width * 0.14}" y="${y}" width="${width * 0.72}" height="${height * 0.028}" rx="10" fill="#ffffff" opacity="0.92"/>` +
    `<rect x="${width * 0.26}" y="${y + height * 0.042}" width="${width * 0.48}" height="${height * 0.018}" rx="8" fill="#ffffff" opacity="0.5"/>`;

  const parts: string[] = [`<rect width="${width}" height="${height}" fill="${bg}"/>`];

  if (layout === 'full-bleed') {
    parts.push(
      `<rect width="${width}" height="${height}" fill="${deviceFill}"/>`,
      `<rect width="${width}" height="${height * 0.22}" fill="#000000" opacity="0.55"/>`,
      caption(height * 0.06),
    );
  } else if (layout === 'text-below') {
    parts.push(
      `<rect x="${width * 0.16}" y="${height * 0.07}" width="${width * 0.68}" height="${height * 0.62}" rx="${width * 0.07}" fill="${deviceFill}"/>`,
      caption(height * 0.78),
    );
  } else if (layout === 'bleed') {
    parts.push(
      caption(height * 0.08),
      `<rect x="${width * 0.1}" y="${height * 0.26}" width="${width * 0.8}" height="${height * 0.82}" rx="${width * 0.08}" fill="${deviceFill}"/>`,
    );
  } else {
    parts.push(
      caption(height * 0.08),
      `<rect x="${width * 0.18}" y="${height * 0.26}" width="${width * 0.64}" height="${height * 0.56}" rx="${width * 0.07}" fill="${deviceFill}"/>`,
    );
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${parts.join('')}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** A category where four of five competitors do the same thing. */
export async function saturatedCategory(): Promise<{ name: string; frames: Buffer[]; source: 'upload' }[]> {
  const dark = ['#0d0f14', '#101218', '#0b0d12', '#12141b'];
  const competitors: { name: string; frames: Buffer[]; source: 'upload' }[] = await Promise.all(
    dark.map(async (bg, i) => ({
      name: `Competitor ${String.fromCharCode(65 + i)}`,
      frames: await Promise.all([
        syntheticCompetitorFrame({ background: bg, layout: 'centered' }),
        syntheticCompetitorFrame({ background: bg, layout: 'centered' }),
      ]),
      source: 'upload' as const,
    })),
  );
  competitors.push({
    name: 'Competitor E',
    frames: await Promise.all([
      syntheticCompetitorFrame({ background: '#f4f4f6', device: '#c9cdd8', layout: 'text-below' }),
    ]),
    source: 'upload' as const,
  });
  return competitors;
}

export interface SyntheticIconOptions {
  background?: string;
  mark?: string;
  /** Rough share of the canvas the mark covers. */
  coverage?: number;
  /** Several small shapes instead of one, to exercise the mark classifier. */
  compound?: boolean;
  size?: number;
}

/** A competitor app icon — a mark on a ground, which is all we measure. */
export async function syntheticIcon(options: SyntheticIconOptions = {}): Promise<Buffer> {
  const size = options.size ?? 512;
  const bg = options.background ?? '#12141b';
  const mark = options.mark ?? '#5b8cff';
  const coverage = options.coverage ?? 0.22;
  const c = size / 2;

  const parts = [`<rect width="${size}" height="${size}" fill="${bg}"/>`];
  if (options.compound) {
    // Sized and spaced so the shapes stay genuinely separate — overlapping
    // circles merge into one blob and the mark reads as a single glyph, which
    // is not what this fixture is for.
    const r = size * Math.sqrt(coverage / Math.PI) * 0.32;
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
      [0, 0],
    ] as const) {
      parts.push(
        `<circle cx="${c + dx * size * 0.17}" cy="${c + dy * size * 0.17}" r="${r}" fill="${mark}"/>`,
      );
    }
  } else {
    const r = size * Math.sqrt(coverage / Math.PI);
    parts.push(`<circle cx="${c}" cy="${c}" r="${r}" fill="${mark}"/>`);
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${parts.join('')}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** A category whose icons nearly all sit on a dark ground. */
export async function saturatedIconCategory(): Promise<{ name: string; icon: Buffer }[]> {
  const specs = [
    { name: 'Competitor A', background: '#0e1016', mark: '#4f7cff' },
    { name: 'Competitor B', background: '#121319', mark: '#61d3a4' },
    { name: 'Competitor C', background: '#0b0d12', mark: '#ffffff' },
    { name: 'Competitor D', background: '#15171f', mark: '#f2b53c', compound: true },
    { name: 'Competitor E', background: '#f3f4f6', mark: '#1d2330' },
  ];
  return Promise.all(
    specs.map(async (s) => ({ name: s.name, icon: await syntheticIcon(s) })),
  );
}
