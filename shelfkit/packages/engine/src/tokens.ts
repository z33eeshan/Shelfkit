/**
 * Design tokens for the composition layer.
 *
 * Every measurement in a composed scene resolves through this module. Nothing
 * in the layout code is allowed to invent a number — that is what keeps
 * "consistent margins across all frames" (preflight check 5) true by
 * construction rather than by inspection.
 */

/** The base grid. Every position and size snaps to a multiple of this. */
export const GRID = 8;

/** Snap a value to the nearest grid multiple. */
export function snap(value: number): number {
  return Math.round(value / GRID) * GRID;
}

/** Snap toward zero — used for sizes, so snapping never grows a box past its bound. */
export function snapDown(value: number): number {
  return Math.floor(value / GRID) * GRID;
}

/** Snap away from zero — used for gaps, so snapping never closes a required gap. */
export function snapUp(value: number): number {
  return Math.ceil(value / GRID) * GRID;
}

/**
 * Spacing scale, in grid units. Layout code names a step; it never writes a
 * pixel value.
 */
export const SPACE = {
  xs: GRID * 1, // 8
  sm: GRID * 2, // 16
  md: GRID * 4, // 32
  lg: GRID * 6, // 48
  xl: GRID * 10, // 80
  xxl: GRID * 16, // 128
} as const;

export type SpaceStep = keyof typeof SPACE;

/**
 * Type sizes expressed as a fraction of canvas height, so a direction renders
 * identically across phone, 7" and 10" canvases without a second set of tokens.
 *
 * The floor matters: preflight check 7 requires a caption to be at least 3.2%
 * of frame height to stay legible at the thumbnail size Play actually shows in
 * search results.
 */
export const TYPE_RATIO = {
  /** Frame 1 hook — the only line that must read at thumbnail scale. */
  hook: 0.062,
  /** Standard frame caption. */
  caption: 0.042,
  /** Supporting line under a caption. */
  support: 0.026,
  /** Smallest size we will ever render a caption at. */
  minCaption: 0.032,
} as const;

/** Line height as a multiple of font size, per role. */
export const LINE_HEIGHT = {
  hook: 1.12,
  caption: 1.18,
  support: 1.35,
} as const;

/**
 * Readable line-length bounds in characters (preflight check 8). Below the
 * floor, text fragments into stubs; above the ceiling, the eye loses the line
 * return on a display-size setting.
 */
export const LINE_LENGTH = {
  min: 12,
  max: 42,
} as const;

/** Caption character budgets. Frame 1 is deliberately tighter — see F6. */
export const CAPTION_BUDGET = {
  hook: 32,
  caption: 48,
  maxLines: { hook: 2, caption: 2, support: 3 },
} as const;

/** Corner radii as a fraction of the shorter canvas edge. */
export const RADIUS_RATIO = {
  device: 0.052,
  card: 0.022,
  chip: 0.5,
} as const;

/** WCAG AA thresholds enforced by preflight checks 9 and 10. */
export const CONTRAST = {
  /** Text against its immediate background. */
  text: 4.5,
  /** A device frame against the canvas behind it — separation, not legibility. */
  deviceSeparation: 1.5,
} as const;
