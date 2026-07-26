/**
 * The eight layout skeletons.
 *
 * An archetype answers one question: given a canvas, where does the copy go
 * and where does the device go? It returns regions only — no colors, no type,
 * no content. Directions supply the style; the solver supplies the content.
 *
 * These same eight are what the Category Map classifies competitor frames
 * into (F3), which is what makes "4 of 5 competitors use a centred device"
 * a statement about the same vocabulary we compose in.
 */

import { GRID, SPACE, snap, snapDown } from '../tokens.js';
import type { Box, DeviceTreatment } from './types.js';

export const ARCHETYPE_IDS = [
  'centered-device',
  'angled-device',
  'cropped-bleed',
  'split-panel',
  'full-bleed-screen',
  'text-above-device',
  'text-below-device',
  'collage',
] as const;

export type ArchetypeId = (typeof ARCHETYPE_IDS)[number];

export const ARCHETYPE_LABELS: Record<ArchetypeId, string> = {
  'centered-device': 'Centered Device',
  'angled-device': 'Angled Device',
  'cropped-bleed': 'Cropped Bleed',
  'split-panel': 'Split Panel',
  'full-bleed-screen': 'Full-Bleed Screen',
  'text-above-device': 'Text Above Device',
  'text-below-device': 'Text Below Device',
  collage: 'Collage / Multi-Device',
};

export interface DeviceSlot {
  box: Box;
  rotation: number;
  treatment: DeviceTreatment;
  /** Which screen from the frame's pool fills this slot. */
  screenIndex: number;
}

export interface ArchetypeInput {
  canvas: { width: number; height: number };
  safe: Box;
  /** Aspect (w/h) of the uploaded app screen. */
  screenAspect: number;
  density: 'minimal' | 'detailed';
  /** Whether the frame has a supporting second line under the caption. */
  hasSupport: boolean;
  /**
   * Frame 1. It gets a taller copy region than the rest of the set, because it
   * is the frame Play shows in search results and the one that has to carry a
   * whole value proposition rather than a feature name.
   */
  isHook?: boolean;
}

export interface ArchetypeLayout {
  id: ArchetypeId;
  captionBox: Box;
  supportBox: Box | null;
  devices: DeviceSlot[];
  align: 'left' | 'center';
  captionValign: 'top' | 'middle' | 'bottom';
  /** A tinted band placed behind text sitting on imagery. */
  scrim: { box: Box; strength: number } | null;
  /** A solid block of color that carries the copy. */
  panel: { box: Box } | null;
}

function snapBox(box: Box): Box {
  return {
    x: snap(box.x),
    y: snap(box.y),
    width: snapDown(box.width),
    height: snapDown(box.height),
  };
}

/**
 * Size a device to fill `area` while holding the screen's aspect ratio.
 * `fill` < 1 leaves breathing room; > 1 lets the device run past the area,
 * which is how bleed treatments are expressed.
 */
function deviceBox(area: Box, screenAspect: number, fill: number, anchor: 'top' | 'center' | 'bottom'): Box {
  let height = area.height * fill;
  let width = height * screenAspect;
  if (width > area.width) {
    width = area.width;
    height = width / screenAspect;
  }
  const x = area.x + (area.width - width) / 2;
  let y: number;
  if (anchor === 'top') y = area.y;
  else if (anchor === 'bottom') y = area.y + area.height - height;
  else y = area.y + (area.height - height) / 2;
  return snapBox({ x, y, width, height });
}

/** Caption block height as a fraction of canvas height. */
function captionHeight(input: ArchetypeInput, base: number): number {
  const bump = input.hasSupport ? 0.05 : 0;
  const densityBump = input.density === 'detailed' ? 0.02 : 0;
  const hookBump = input.isHook ? 0.05 : 0;
  return input.canvas.height * (base + bump + densityBump + hookBump);
}

function splitCaption(
  region: Box,
  hasSupport: boolean,
): { captionBox: Box; supportBox: Box | null } {
  if (!hasSupport) return { captionBox: snapBox(region), supportBox: null };
  const gap = SPACE.sm;
  const supportHeight = snapDown(region.height * 0.3);
  const captionH = region.height - supportHeight - gap;
  return {
    captionBox: snapBox({ ...region, height: captionH }),
    supportBox: snapBox({
      x: region.x,
      y: region.y + captionH + gap,
      width: region.width,
      height: supportHeight,
    }),
  };
}

type Builder = (input: ArchetypeInput) => ArchetypeLayout;

const builders: Record<ArchetypeId, Builder> = {
  'centered-device': (input) => {
    const { safe } = input;
    const capH = captionHeight(input, 0.14);
    const region = { x: safe.x, y: safe.y, width: safe.width, height: capH };
    const { captionBox, supportBox } = splitCaption(region, input.hasSupport);
    const deviceArea: Box = {
      x: safe.x,
      y: safe.y + capH + SPACE.lg,
      width: safe.width,
      height: safe.height - capH - SPACE.lg,
    };
    return {
      id: 'centered-device',
      captionBox,
      supportBox,
      devices: [{ box: deviceBox(deviceArea, input.screenAspect, 0.9, 'center'), rotation: 0, treatment: 'framed', screenIndex: 0 }],
      align: 'center',
      captionValign: 'middle',
      scrim: null,
      panel: null,
    };
  },

  'angled-device': (input) => {
    const { safe } = input;
    const capH = captionHeight(input, 0.14);
    const region = { x: safe.x, y: safe.y, width: safe.width, height: capH };
    const { captionBox, supportBox } = splitCaption(region, input.hasSupport);
    const deviceArea: Box = {
      x: safe.x,
      y: safe.y + capH + SPACE.lg,
      width: safe.width,
      height: safe.height - capH - SPACE.lg,
    };
    // Rotation shrinks the usable footprint, so the device is sized down to
    // keep its rotated ink box inside the safe area.
    return {
      id: 'angled-device',
      captionBox,
      supportBox,
      devices: [{ box: deviceBox(deviceArea, input.screenAspect, 0.78, 'center'), rotation: -7, treatment: 'angled', screenIndex: 0 }],
      align: 'center',
      captionValign: 'middle',
      scrim: null,
      panel: null,
    };
  },

  'cropped-bleed': (input) => {
    const { safe, canvas } = input;
    const capH = captionHeight(input, 0.15);
    const region = { x: safe.x, y: safe.y, width: safe.width, height: capH };
    const { captionBox, supportBox } = splitCaption(region, input.hasSupport);
    const top = safe.y + capH + SPACE.lg;
    // The device runs off the bottom edge on purpose — bleed reads as depth
    // and buys a larger, more legible screen than a contained device can.
    const available: Box = { x: safe.x, y: top, width: safe.width, height: canvas.height - top };
    const box = deviceBox(available, input.screenAspect, 1.18, 'top');
    return {
      id: 'cropped-bleed',
      captionBox,
      supportBox,
      devices: [{ box, rotation: 0, treatment: 'cropped-bleed', screenIndex: 0 }],
      align: 'center',
      captionValign: 'middle',
      scrim: null,
      panel: null,
    };
  },

  'split-panel': (input) => {
    const { safe, canvas } = input;
    const panelHeight = snapDown(canvas.height * (input.density === 'detailed' ? 0.34 : 0.3));
    const panelBox: Box = {
      x: 0,
      y: canvas.height - panelHeight,
      width: canvas.width,
      height: panelHeight,
    };
    const inset = SPACE.md;
    const region: Box = {
      x: safe.x,
      y: panelBox.y + inset,
      width: safe.width,
      height: panelHeight - inset * 2,
    };
    const { captionBox, supportBox } = splitCaption(region, input.hasSupport);
    const deviceArea: Box = {
      x: safe.x,
      y: safe.y,
      width: safe.width,
      height: panelBox.y - safe.y + panelHeight * 0.22,
    };
    return {
      id: 'split-panel',
      captionBox,
      supportBox,
      devices: [{ box: deviceBox(deviceArea, input.screenAspect, 0.94, 'top'), rotation: 0, treatment: 'framed', screenIndex: 0 }],
      align: 'left',
      captionValign: 'middle',
      scrim: null,
      panel: { box: panelBox },
    };
  },

  'full-bleed-screen': (input) => {
    const { safe, canvas } = input;
    const capH = captionHeight(input, 0.16);
    const scrimHeight = snap(capH + SPACE.xl);
    const region: Box = {
      x: safe.x,
      y: safe.y + SPACE.md,
      width: safe.width,
      height: capH,
    };
    const { captionBox, supportBox } = splitCaption(region, input.hasSupport);
    return {
      id: 'full-bleed-screen',
      captionBox,
      supportBox,
      // The screen fills the canvas; the scrim is what makes copy on top of it
      // legible, and preflight measures contrast against the scrim, not the
      // raw pixels underneath.
      devices: [
        {
          box: { x: 0, y: 0, width: canvas.width, height: canvas.height },
          rotation: 0,
          treatment: 'bare',
          screenIndex: 0,
        },
      ],
      align: 'center',
      captionValign: 'middle',
      scrim: { box: { x: 0, y: 0, width: canvas.width, height: scrimHeight }, strength: 0.82 },
      panel: null,
    };
  },

  'text-above-device': (input) => {
    const { safe } = input;
    const capH = captionHeight(input, 0.16);
    const region = { x: safe.x, y: safe.y, width: safe.width, height: capH };
    const { captionBox, supportBox } = splitCaption(region, input.hasSupport);
    const deviceArea: Box = {
      x: safe.x,
      y: safe.y + capH + SPACE.md,
      width: safe.width,
      height: safe.height - capH - SPACE.md,
    };
    return {
      id: 'text-above-device',
      captionBox,
      supportBox,
      devices: [{ box: deviceBox(deviceArea, input.screenAspect, 1, 'top'), rotation: 0, treatment: 'framed', screenIndex: 0 }],
      align: 'left',
      captionValign: 'top',
      scrim: null,
      panel: null,
    };
  },

  'text-below-device': (input) => {
    const { safe } = input;
    const capH = captionHeight(input, 0.15);
    const deviceArea: Box = {
      x: safe.x,
      y: safe.y,
      width: safe.width,
      height: safe.height - capH - SPACE.lg,
    };
    const region: Box = {
      x: safe.x,
      y: safe.y + safe.height - capH,
      width: safe.width,
      height: capH,
    };
    const { captionBox, supportBox } = splitCaption(region, input.hasSupport);
    return {
      id: 'text-below-device',
      captionBox,
      supportBox,
      devices: [{ box: deviceBox(deviceArea, input.screenAspect, 1, 'top'), rotation: 0, treatment: 'framed', screenIndex: 0 }],
      align: 'center',
      captionValign: 'bottom',
      scrim: null,
      panel: null,
    };
  },

  collage: (input) => {
    const { safe } = input;
    const capH = captionHeight(input, 0.14);
    const region = { x: safe.x, y: safe.y, width: safe.width, height: capH };
    const { captionBox, supportBox } = splitCaption(region, input.hasSupport);
    const top = safe.y + capH + SPACE.lg;
    const area: Box = { x: safe.x, y: top, width: safe.width, height: safe.height - capH - SPACE.lg };

    const slotWidth = (area.width - SPACE.md) / 2;
    const primaryH = Math.min(area.height, (slotWidth * 1.06) / input.screenAspect);
    const secondaryH = primaryH * 0.86;

    const primary = snapBox({
      x: area.x,
      y: area.y + (area.height - primaryH) / 2,
      width: (primaryH * input.screenAspect),
      height: primaryH,
    });
    const secondary = snapBox({
      x: area.x + area.width - secondaryH * input.screenAspect,
      y: area.y + (area.height - secondaryH) / 2 + GRID * 6,
      width: secondaryH * input.screenAspect,
      height: secondaryH,
    });

    return {
      id: 'collage',
      captionBox,
      supportBox,
      devices: [
        { box: secondary, rotation: 5, treatment: 'framed', screenIndex: 1 },
        { box: primary, rotation: -4, treatment: 'framed', screenIndex: 0 },
      ],
      align: 'center',
      captionValign: 'middle',
      scrim: null,
      panel: null,
    };
  },
};

export function buildArchetype(id: ArchetypeId, input: ArchetypeInput): ArchetypeLayout {
  const builder = builders[id];
  if (!builder) throw new Error(`Unknown layout archetype: ${id}`);
  return builder(input);
}

/** How many distinct screens an archetype can show at once. */
export function screenSlots(id: ArchetypeId): number {
  return id === 'collage' ? 2 : 1;
}
