/**
 * The motif library.
 *
 * Every mark is a vector composition on a 512-unit grid with a declared stroke
 * width — not a raster, and not an AI image. That matters for one specific
 * reason: because we know the geometry, we can *compute* whether the mark
 * survives at 48px (the size Play actually shows it at in search results)
 * instead of hoping it does. A generated raster can only be inspected after
 * the fact.
 */

import type { LoadedFont } from '../text/font.js';

export const ICON_GRID = 512;

export interface MotifPath {
  d: string;
  kind: 'stroke' | 'fill';
}

export interface Motif {
  id: string;
  label: string;
  paths: MotifPath[];
  /** Stroke width in grid units. Zero when the mark is fill-only. */
  strokeUnits: number;
  /**
   * Narrowest fill feature in grid units, for fill-only marks. Used by the
   * legibility check the same way strokeUnits is.
   */
  minFeatureUnits: number;
}

export interface MotifContext {
  /** Centre of the design circle, in grid units. */
  cx: number;
  cy: number;
  /** Radius the mark must stay inside. */
  r: number;
  /** Stroke width in grid units. */
  stroke: number;
  appName: string;
  /** Supplied only for the monogram motif. */
  font?: LoadedFont;
}

const n = (v: number): string => (Math.round(v * 100) / 100).toString();

/** Point on a circle, angle in degrees, 0 = right, clockwise positive. */
function pt(ctx: MotifContext, angle: number, radius: number): [number, number] {
  const rad = (angle * Math.PI) / 180;
  return [ctx.cx + Math.cos(rad) * radius, ctx.cy + Math.sin(rad) * radius];
}

function arc(ctx: MotifContext, from: number, to: number, radius: number): string {
  const [x0, y0] = pt(ctx, from, radius);
  const [x1, y1] = pt(ctx, to, radius);
  const large = Math.abs(to - from) > 180 ? 1 : 0;
  const sweep = to > from ? 1 : 0;
  return `M ${n(x0)} ${n(y0)} A ${n(radius)} ${n(radius)} 0 ${large} ${sweep} ${n(x1)} ${n(y1)}`;
}

function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h / 2);
  return (
    `M ${n(x + rr)} ${n(y)} H ${n(x + w - rr)} A ${n(rr)} ${n(rr)} 0 0 1 ${n(x + w)} ${n(y + rr)} ` +
    `V ${n(y + h - rr)} A ${n(rr)} ${n(rr)} 0 0 1 ${n(x + w - rr)} ${n(y + h)} ` +
    `H ${n(x + rr)} A ${n(rr)} ${n(rr)} 0 0 1 ${n(x)} ${n(y + h - rr)} ` +
    `V ${n(y + rr)} A ${n(rr)} ${n(rr)} 0 0 1 ${n(x + rr)} ${n(y)} Z`
  );
}

export type MotifBuilder = (ctx: MotifContext) => Motif;

const check: MotifBuilder = (ctx) => ({
  id: 'check',
  label: 'Check',
  strokeUnits: ctx.stroke,
  minFeatureUnits: ctx.stroke,
  paths: [
    {
      kind: 'stroke',
      d:
        `M ${n(ctx.cx - ctx.r * 0.62)} ${n(ctx.cy + ctx.r * 0.04)} ` +
        `L ${n(ctx.cx - ctx.r * 0.18)} ${n(ctx.cy + ctx.r * 0.48)} ` +
        `L ${n(ctx.cx + ctx.r * 0.64)} ${n(ctx.cy - ctx.r * 0.48)}`,
    },
  ],
});

const bars: MotifBuilder = (ctx) => {
  const width = ctx.stroke * 1.05;
  const gap = ctx.r * 0.34;
  const base = ctx.cy + ctx.r * 0.62;
  const heights = [0.55, 0.9, 1.24].map((h) => ctx.r * h);
  return {
    id: 'bars',
    label: 'Bars',
    strokeUnits: 0,
    minFeatureUnits: width,
    paths: heights.map((h, i) => ({
      kind: 'fill' as const,
      d: roundedRect(ctx.cx - gap - width / 2 + i * gap, base - h, width, h, width / 2),
    })),
  };
};

const ledger: MotifBuilder = (ctx) => {
  const rows = [-0.46, 0, 0.46];
  const paths: MotifPath[] = rows.map((offset, i) => ({
    kind: 'stroke' as const,
    d:
      `M ${n(ctx.cx - ctx.r * 0.26)} ${n(ctx.cy + ctx.r * offset)} ` +
      `H ${n(ctx.cx + ctx.r * (i === 2 ? 0.34 : 0.62))}`,
  }));
  paths.unshift({
    kind: 'stroke',
    d: `M ${n(ctx.cx - ctx.r * 0.64)} ${n(ctx.cy - ctx.r * 0.62)} V ${n(ctx.cy + ctx.r * 0.62)}`,
  });
  return { id: 'ledger', label: 'Ledger', strokeUnits: ctx.stroke, minFeatureUnits: ctx.stroke, paths };
};

const pulse: MotifBuilder = (ctx) => ({
  id: 'pulse',
  label: 'Pulse',
  strokeUnits: ctx.stroke,
  minFeatureUnits: ctx.stroke,
  paths: [
    {
      kind: 'stroke',
      d:
        `M ${n(ctx.cx - ctx.r * 0.74)} ${n(ctx.cy)} H ${n(ctx.cx - ctx.r * 0.34)} ` +
        `L ${n(ctx.cx - ctx.r * 0.12)} ${n(ctx.cy - ctx.r * 0.56)} ` +
        `L ${n(ctx.cx + ctx.r * 0.12)} ${n(ctx.cy + ctx.r * 0.44)} ` +
        `L ${n(ctx.cx + ctx.r * 0.3)} ${n(ctx.cy)} H ${n(ctx.cx + ctx.r * 0.74)}`,
    },
  ],
});

const orbit: MotifBuilder = (ctx) => ({
  id: 'orbit',
  label: 'Orbit',
  strokeUnits: ctx.stroke,
  minFeatureUnits: ctx.stroke,
  paths: [
    { kind: 'stroke', d: arc(ctx, -140, 120, ctx.r * 0.82) },
    { kind: 'stroke', d: arc(ctx, 40, 300, ctx.r * 0.4) },
  ],
});

const stack: MotifBuilder = (ctx) => {
  const size = ctx.r * 0.82;
  const step = ctx.r * 0.32;
  return {
    id: 'stack',
    label: 'Stack',
    strokeUnits: ctx.stroke,
    minFeatureUnits: ctx.stroke,
    paths: [0, 1].map((i) => ({
      kind: 'stroke' as const,
      d: roundedRect(
        ctx.cx - size / 2 - step / 2 + i * step,
        ctx.cy - size / 2 - step / 2 + i * step,
        size,
        size,
        size * 0.26,
      ),
    })),
  };
};

const nodes: MotifBuilder = (ctx) => {
  const spoke = ctx.r * 0.74;
  const dot = ctx.stroke * 0.95;
  const angles = [-90, 30, 150];
  const paths: MotifPath[] = angles.map((a) => {
    const [x, y] = pt(ctx, a, spoke);
    return { kind: 'stroke' as const, d: `M ${n(ctx.cx)} ${n(ctx.cy)} L ${n(x)} ${n(y)}` };
  });
  for (const a of angles) {
    const [x, y] = pt(ctx, a, spoke);
    paths.push({
      kind: 'fill',
      d: `M ${n(x - dot)} ${n(y)} a ${n(dot)} ${n(dot)} 0 1 0 ${n(dot * 2)} 0 a ${n(dot)} ${n(dot)} 0 1 0 ${n(-dot * 2)} 0 Z`,
    });
  }
  return { id: 'nodes', label: 'Nodes', strokeUnits: ctx.stroke, minFeatureUnits: dot * 2, paths };
};

const shield: MotifBuilder = (ctx) => ({
  id: 'shield',
  label: 'Shield',
  strokeUnits: ctx.stroke,
  minFeatureUnits: ctx.stroke,
  paths: [
    {
      kind: 'stroke',
      d:
        `M ${n(ctx.cx)} ${n(ctx.cy - ctx.r * 0.76)} ` +
        `L ${n(ctx.cx + ctx.r * 0.62)} ${n(ctx.cy - ctx.r * 0.42)} ` +
        `V ${n(ctx.cy + ctx.r * 0.1)} ` +
        `Q ${n(ctx.cx + ctx.r * 0.62)} ${n(ctx.cy + ctx.r * 0.58)} ${n(ctx.cx)} ${n(ctx.cy + ctx.r * 0.78)} ` +
        `Q ${n(ctx.cx - ctx.r * 0.62)} ${n(ctx.cy + ctx.r * 0.58)} ${n(ctx.cx - ctx.r * 0.62)} ${n(ctx.cy + ctx.r * 0.1)} ` +
        `V ${n(ctx.cy - ctx.r * 0.42)} Z`,
    },
  ],
});

const aperture: MotifBuilder = (ctx) => {
  const paths: MotifPath[] = [];
  for (const a of [-90, 30, 150]) {
    const [x0, y0] = pt(ctx, a, ctx.r * 0.28);
    const [x1, y1] = pt(ctx, a, ctx.r * 0.86);
    paths.push({ kind: 'stroke', d: `M ${n(x0)} ${n(y0)} L ${n(x1)} ${n(y1)}` });
  }
  paths.push({ kind: 'stroke', d: arc(ctx, -180, 179.9, ctx.r * 0.86) });
  return { id: 'aperture', label: 'Aperture', strokeUnits: ctx.stroke, minFeatureUnits: ctx.stroke, paths };
};

const bolt: MotifBuilder = (ctx) => ({
  id: 'bolt',
  label: 'Bolt',
  strokeUnits: 0,
  minFeatureUnits: ctx.r * 0.34,
  paths: [
    {
      kind: 'fill',
      d:
        `M ${n(ctx.cx + ctx.r * 0.34)} ${n(ctx.cy - ctx.r * 0.82)} ` +
        `L ${n(ctx.cx - ctx.r * 0.46)} ${n(ctx.cy + ctx.r * 0.1)} ` +
        `H ${n(ctx.cx + ctx.r * 0.02)} ` +
        `L ${n(ctx.cx - ctx.r * 0.24)} ${n(ctx.cy + ctx.r * 0.82)} ` +
        `L ${n(ctx.cx + ctx.r * 0.52)} ${n(ctx.cy - ctx.r * 0.14)} ` +
        `H ${n(ctx.cx + ctx.r * 0.06)} Z`,
    },
  ],
});

/**
 * A letterform mark, cut from the same font stack the screenshots use.
 *
 * Included because a monogram is often the right answer for a young app with
 * no established symbol — and because it keeps the icon and the listing
 * typography visibly related, which is the whole coherence argument.
 */
const monogram: MotifBuilder = (ctx) => {
  const letter = (ctx.appName.trim()[0] ?? 'A').toUpperCase();
  if (!ctx.font) {
    return { id: 'monogram', label: 'Monogram', strokeUnits: 0, minFeatureUnits: 0, paths: [] };
  }
  const size = ctx.r * 1.72;
  const width = ctx.font.advance(letter, size);
  const x = ctx.cx - width / 2;
  const y = ctx.cy + size * 0.36;
  return {
    id: 'monogram',
    label: 'Monogram',
    strokeUnits: 0,
    // A bold letterform's thinnest stem is roughly a sixth of its cap height;
    // that is the feature that has to survive the 48px check.
    minFeatureUnits: size * 0.16,
    paths: [{ kind: 'fill', d: ctx.font.outline(letter, x, y, size) }],
  };
};

export const MOTIFS: Record<string, MotifBuilder> = {
  check,
  bars,
  ledger,
  pulse,
  orbit,
  stack,
  nodes,
  shield,
  aperture,
  bolt,
  monogram,
};

export type MotifId = keyof typeof MOTIFS;

/** Motifs that suit a category, most apt first. Falls back to neutral marks. */
export function motifsForCategory(category: string): MotifId[] {
  const key = category.trim().toLowerCase();
  const table: Record<string, MotifId[]> = {
    finance: ['ledger', 'bars', 'shield', 'check'],
    productivity: ['check', 'stack', 'ledger', 'bolt'],
    health: ['pulse', 'orbit', 'shield', 'nodes'],
    fitness: ['pulse', 'bolt', 'orbit', 'aperture'],
    education: ['stack', 'nodes', 'aperture', 'check'],
    social: ['nodes', 'orbit', 'aperture', 'stack'],
    photo: ['aperture', 'orbit', 'stack', 'bolt'],
    photography: ['aperture', 'orbit', 'stack', 'bolt'],
    travel: ['orbit', 'aperture', 'nodes', 'bolt'],
    security: ['shield', 'check', 'nodes', 'aperture'],
    utilities: ['bolt', 'stack', 'aperture', 'check'],
    business: ['bars', 'ledger', 'stack', 'check'],
  };
  const matched = Object.entries(table).find(([k]) => key.includes(k))?.[1];
  const neutral: MotifId[] = ['orbit', 'stack', 'aperture', 'nodes', 'monogram'];
  return [...new Set([...(matched ?? []), ...neutral])];
}
