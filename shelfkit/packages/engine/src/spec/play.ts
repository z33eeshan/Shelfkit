/**
 * Google Play store-listing asset specification.
 *
 * These are not documentation — they are product logic. The preflight layer
 * reads directly from here, and the export layer sizes canvases from here, so
 * a spec change lands in one place.
 *
 * Source: Play Console "Main store listing" requirements and
 * "Add preview assets to showcase your app" (support.google.com/googleplay/
 * android-developer/answer/9866151).
 */

import { GRID } from '../tokens.js';

/** Hard limits Google enforces on screenshot uploads. */
export const SCREENSHOT_RULES = {
  /** Shortest edge may not be below this, in px. */
  minDimension: 320,
  /** Longest edge may not exceed this, in px. */
  maxDimension: 3840,
  /** Longest edge may not exceed this multiple of the shortest edge. */
  maxEdgeRatio: 2,
  /** Aspect ratio (w/h) must sit inside this closed interval — 1:2 to 2:1. */
  minAspect: 0.5,
  maxAspect: 2,
  /** Accepted encodings. PNG must be 24-bit — no alpha channel. */
  formats: ['jpeg', 'png24'] as const,
  /** Minimum count required to publish a listing. */
  minCount: 2,
  /** Count required for eligibility in Play's recommendation surfaces. */
  recommendedCount: 4,
  /** Maximum accepted per form factor. */
  maxCount: 8,
  /**
   * Not a Google rule — our own quality floor. Google accepts 320px, but a
   * sub-1080 shortest edge looks amateur on modern devices, so preflight
   * warns rather than blocks.
   */
  qualityFloorShortEdge: 1080,
} as const;

export type ScreenshotFormat = (typeof SCREENSHOT_RULES.formats)[number];

/** A target canvas a listing asset is rendered at. */
export interface DeviceClass {
  id: string;
  /** Human label used in the UI and in export folder names. */
  label: string;
  width: number;
  height: number;
  /** Which Play form-factor bucket this counts against for the 8-asset cap. */
  formFactor: 'phone' | 'tablet7' | 'tablet10';
  orientation: 'portrait' | 'landscape';
  /**
   * Inset from each edge that must stay clear of text, as a fraction of the
   * shorter canvas edge. Play crops listing imagery differently across
   * surfaces; keeping copy inside this band survives all of them.
   */
  safeAreaRatio: number;
}

export const DEVICE_CLASSES = {
  phone_portrait: {
    id: 'phone_portrait',
    label: 'Phone',
    width: 1080,
    height: 1920,
    formFactor: 'phone',
    orientation: 'portrait',
    safeAreaRatio: 0.06,
  },
  phone_landscape: {
    id: 'phone_landscape',
    label: 'Phone (landscape)',
    width: 1920,
    height: 1080,
    formFactor: 'phone',
    orientation: 'landscape',
    safeAreaRatio: 0.06,
  },
  tablet7: {
    id: 'tablet7',
    label: '7-inch tablet',
    width: 1200,
    height: 1920,
    formFactor: 'tablet7',
    orientation: 'portrait',
    safeAreaRatio: 0.055,
  },
  tablet10: {
    id: 'tablet10',
    label: '10-inch tablet',
    width: 1920,
    height: 2560,
    formFactor: 'tablet10',
    orientation: 'portrait',
    safeAreaRatio: 0.05,
  },
} as const satisfies Record<string, DeviceClass>;

export type DeviceClassId = keyof typeof DEVICE_CLASSES;

/** The device classes a v1 store kit ships. */
export const DEFAULT_KIT_DEVICES: DeviceClassId[] = ['phone_portrait', 'tablet7', 'tablet10'];

/** App icon: 512x512, 32-bit PNG. Alpha is permitted here, unlike screenshots. */
export const ICON_SPEC = {
  width: 512,
  height: 512,
  format: 'png32' as const,
  /**
   * The size the icon is actually judged at — a Play search-results row.
   * Legibility is validated here, not at 512.
   */
  legibilitySize: 48,
  /**
   * Play applies its own corner rounding to the store icon, so the uploaded
   * 512 asset must be a full-bleed square. Pre-rounding it is a common and
   * very visible mistake — the baked corners show as dark notches inside
   * Play's mask. We export square and only round in previews.
   */
  preRoundCorners: false,
  /** Corner radius Play renders the store icon at, as a fraction of the edge. */
  displayCornerRatio: 0.22,
  /**
   * Keep the mark out of the corners Play rounds away.
   */
  storeSafeRatio: 0.08,
  /**
   * Android adaptive icons, expressed against the 108dp layer canvas.
   *
   * The system masks the layers to 72dp in a launcher-chosen shape, and only
   * the inner 66dp circle is guaranteed visible on every device. Anything
   * outside `adaptiveSafeRatio` is liable to be cropped by some launcher.
   */
  adaptiveMaskRatio: 72 / 108,
  adaptiveSafeRatio: 66 / 108,
  /** Android launcher density set, in px. */
  densities: [
    { name: 'mdpi', size: 48 },
    { name: 'hdpi', size: 72 },
    { name: 'xhdpi', size: 96 },
    { name: 'xxhdpi', size: 144 },
    { name: 'xxxhdpi', size: 192 },
  ],
} as const;

/**
 * Feature graphic: 1024x500. Surfaces on the listing when a promo video
 * exists, where it also acts as the video thumbnail.
 */
export const FEATURE_GRAPHIC_SPEC = {
  width: 1024,
  height: 500,
  /** JPEG or 24-bit PNG, no alpha — same encoding rules as screenshots. */
  formats: ['jpeg', 'png24'] as const,
  /** This asset gets cropped on several surfaces; keep copy well inside. */
  safeAreaRatio: 0.1,
  /**
   * Our own conservative standard, not a Google rule: Play renders this asset
   * at several aspect ratios and trims the sides on some of them, so copy is
   * kept inside the central band rather than merely inside the edge inset.
   * A headline that reads fine on the listing and loses its first word on a
   * cropped surface is the failure this prevents.
   */
  cropSafeWidthRatio: 0.8,
  /** Minimum headline size as a fraction of height — it is shown small. */
  minHeadlineRatio: 0.075,
} as const;

export type FeatureGraphicFormat = (typeof FEATURE_GRAPHIC_SPEC.formats)[number];

/** Edge-safe and crop-safe rectangles for the feature graphic, in pixels. */
export function featureGraphicSafeAreas(): {
  safe: { x: number; y: number; width: number; height: number };
  cropSafe: { x: number; y: number; width: number; height: number };
} {
  const { width, height, safeAreaRatio, cropSafeWidthRatio } = FEATURE_GRAPHIC_SPEC;
  const inset = Math.ceil((Math.min(width, height) * safeAreaRatio) / GRID) * GRID;
  const cropWidth = Math.floor((width * cropSafeWidthRatio) / GRID) * GRID;
  // Play's 500px canvas height is not a multiple of the 8px grid, so the safe
  // height is snapped *down* rather than left off-grid. Erring inward keeps the
  // grid rule and the safe-area rule compatible — the same conflict that made
  // the screenshot preflight fail to converge before the insets were aligned.
  const safeHeight = Math.floor((height - inset * 2) / GRID) * GRID;
  return {
    safe: { x: inset, y: inset, width: width - inset * 2, height: safeHeight },
    cropSafe: {
      x: Math.round((width - cropWidth) / 2 / GRID) * GRID,
      y: inset,
      width: cropWidth,
      height: safeHeight,
    },
  };
}

/**
 * Store Listing Experiments limits. These drive the advice in the experiment
 * pack — knowing you can only run one default-graphics test at a time is what
 * lets us tell a user which variant to run first.
 */
export const PLAY_EXPERIMENTS = {
  maxConcurrentLocalized: 5,
  maxConcurrentDefaultGraphics: 1,
  recommendedMinRuntimeDays: 7,
} as const;

/** Apple Product Page Optimization limits. Phase 2, but the pack cites them. */
export const APPLE_PPO = {
  maxTreatments: 3,
  maxDurationDays: 90,
  recommendedViewsPerVariant: 5000,
  recommendedRuntimeDays: [14, 21] as const,
} as const;

export interface DimensionVerdict {
  valid: boolean;
  failures: string[];
}

/**
 * Validate a raw pixel size against Play's screenshot rules. Used by preflight
 * check 11 and by the editor whenever a custom canvas size is entered.
 */
export function validateScreenshotDimensions(width: number, height: number): DimensionVerdict {
  const failures: string[] = [];
  const short = Math.min(width, height);
  const long = Math.max(width, height);

  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    failures.push('Dimensions must be whole pixels.');
  }
  if (short < SCREENSHOT_RULES.minDimension) {
    failures.push(`Shortest edge is ${short}px; Play requires at least ${SCREENSHOT_RULES.minDimension}px.`);
  }
  if (long > SCREENSHOT_RULES.maxDimension) {
    failures.push(`Longest edge is ${long}px; Play allows at most ${SCREENSHOT_RULES.maxDimension}px.`);
  }
  if (long > short * SCREENSHOT_RULES.maxEdgeRatio) {
    failures.push(
      `Longest edge (${long}px) exceeds ${SCREENSHOT_RULES.maxEdgeRatio}x the shortest edge (${short}px).`,
    );
  }
  const aspect = width / height;
  if (aspect < SCREENSHOT_RULES.minAspect || aspect > SCREENSHOT_RULES.maxAspect) {
    failures.push(`Aspect ratio ${aspect.toFixed(3)} is outside Play's 1:2 to 2:1 range.`);
  }
  return { valid: failures.length === 0, failures };
}

/** Frame-count verdict for one form factor. */
export function validateFrameCount(count: number): {
  publishable: boolean;
  recommended: boolean;
  overLimit: boolean;
  message: string;
} {
  const publishable = count >= SCREENSHOT_RULES.minCount;
  const recommended = count >= SCREENSHOT_RULES.recommendedCount;
  const overLimit = count > SCREENSHOT_RULES.maxCount;
  let message: string;
  if (overLimit) {
    message = `${count} frames exceeds Play's limit of ${SCREENSHOT_RULES.maxCount} per form factor.`;
  } else if (!publishable) {
    message = `${count} frame${count === 1 ? '' : 's'} — Play requires at least ${SCREENSHOT_RULES.minCount} to publish.`;
  } else if (!recommended) {
    message = `${count} frames will publish, but ${SCREENSHOT_RULES.recommendedCount}+ is required for Play's recommendation surfaces.`;
  } else {
    message = `${count} frames — publishable and eligible for recommendation surfaces.`;
  }
  return { publishable, recommended, overLimit, message };
}

/**
 * Safe-area rectangle for a device class, in canvas pixels.
 *
 * The inset is rounded *up* to a whole grid step. That is not cosmetic: if the
 * safe area sat off-grid, every box derived from it would land a pixel outside
 * once the layout snapped to the grid, and the safe-area check and the grid
 * check would each keep undoing the other's fix. Rounding up keeps the two
 * rules compatible and errs toward the conservative side.
 */
export function safeArea(device: DeviceClass): { x: number; y: number; width: number; height: number } {
  const raw = Math.min(device.width, device.height) * device.safeAreaRatio;
  const inset = Math.ceil(raw / GRID) * GRID;
  return {
    x: inset,
    y: inset,
    width: device.width - inset * 2,
    height: device.height - inset * 2,
  };
}
