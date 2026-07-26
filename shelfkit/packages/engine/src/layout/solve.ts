/**
 * The composition layer.
 *
 * Deterministic, token-driven, and entirely separate from anything generative:
 * a model may write the words and propose a palette, but a real layout system
 * with real typography rules draws the pixels. That split is what lets us
 * promise no overlapping text, no missing fonts and no clipped captions — a
 * generative image model cannot make that promise about its own output.
 */

import { type DeviceClass, safeArea } from '../spec/play.js';
import { LINE_HEIGHT, RADIUS_RATIO, SPACE, TYPE_RATIO, snap } from '../tokens.js';
import { mix, type RGB } from '../color/core.js';
import { type CharBudget, type Box, charBudget, fitText } from '../text/fit.js';
import type { FontRegistry } from '../text/font.js';
import { type ArchetypeLayout, buildArchetype } from './archetypes.js';
import { captionEmphasis, type SequencedFrame } from '../copy/narrative.js';
import type { CreativeDirection } from '../direction/generate.js';
import { resolveCollisions } from './collide.js';
import { type ImageRef, type Scene, type SceneNode, fillBaseColor } from './types.js';

export interface FramePlan {
  frame: SequencedFrame;
  direction: CreativeDirection;
  device: DeviceClass;
  layout: ArchetypeLayout;
  /** Budget the caption generator is constrained to. */
  captionBudget: CharBudget;
  supportBudget: CharBudget | null;
  captionTargetSize: number;
  captionMinSize: number;
}

export interface PlanInput {
  frame: SequencedFrame;
  direction: CreativeDirection;
  device: DeviceClass;
  fonts: FontRegistry;
}

/**
 * Phase one: place the boxes and derive the character budgets.
 *
 * This runs before a single word is written. The layout decides how long the
 * copy may be — never the other way around.
 */
export function planFrame(input: PlanInput): FramePlan {
  const { frame, direction, device, fonts } = input;
  const safe = safeArea(device);
  const screenAspect = frame.screen.width / frame.screen.height;

  const layout = buildArchetype(direction.archetype, {
    canvas: { width: device.width, height: device.height },
    safe,
    screenAspect,
    density: direction.density,
    hasSupport: direction.density === 'detailed',
    isHook: frame.role === 'hook',
  });

  const emphasis = captionEmphasis(frame.role, frame.index);
  const ratio = frame.role === 'hook' ? TYPE_RATIO.hook : TYPE_RATIO.caption;
  const captionTargetSize = Math.round(device.height * ratio * emphasis);
  const captionMinSize = Math.round(device.height * TYPE_RATIO.minCaption);

  const captionFont = fonts.resolve({
    family: direction.type.captionFamily,
    weight: direction.type.captionWeight,
  });
  const supportFont = fonts.resolve({
    family: direction.type.supportFamily,
    weight: direction.type.supportWeight,
  });

  const captionMaxLines = frame.role === 'hook' ? 2 : 2;
  const budget = charBudget(
    captionFont,
    layout.captionBox,
    captionTargetSize,
    captionMinSize,
    LINE_HEIGHT[frame.role === 'hook' ? 'hook' : 'caption'],
    captionMaxLines,
    direction.type.letterSpacing,
  );

  const supportBudget = layout.supportBox
    ? charBudget(
        supportFont,
        layout.supportBox,
        Math.round(device.height * TYPE_RATIO.support),
        Math.round(device.height * TYPE_RATIO.support * 0.85),
        LINE_HEIGHT.support,
        3,
      )
    : null;

  return {
    frame,
    direction,
    device,
    layout,
    captionBudget: budget,
    supportBudget,
    captionTargetSize,
    captionMinSize,
  };
}

export interface FrameContent {
  caption: string;
  support?: string;
}

function toImageRef(screen: { id: string; data: Buffer; width: number; height: number }): ImageRef {
  return { id: screen.id, data: screen.data, width: screen.width, height: screen.height };
}

/**
 * Phase two: turn a plan plus its copy into a fully-resolved Scene.
 *
 * Every text node leaves here with its lines already broken and its size
 * already solved. Nothing downstream re-measures.
 */
export function composeScene(plan: FramePlan, content: FrameContent, fonts: FontRegistry): Scene {
  const { direction, device, layout, frame } = plan;
  const palette = direction.palette;
  const nodes: SceneNode[] = [];
  let z = 0;

  const shortEdge = Math.min(device.width, device.height);

  nodes.push({
    kind: 'rect',
    id: 'background',
    role: 'background',
    box: { x: 0, y: 0, width: device.width, height: device.height },
    z: z++,
    decorative: true,
    fill: direction.palette.background,
    radius: 0,
  });

  if (layout.panel) {
    nodes.push({
      kind: 'rect',
      id: 'panel',
      role: 'panel',
      box: layout.panel.box,
      z: z++,
      decorative: true,
      fill: { type: 'solid', color: palette.panel },
      radius: 0,
    });
  }

  const screens = [frame.screen, frame.secondaryScreen ?? frame.screen];
  layout.devices.forEach((slot, i) => {
    const screen = screens[Math.min(slot.screenIndex, screens.length - 1)] ?? frame.screen;
    const bezel =
      slot.treatment === 'framed' || slot.treatment === 'angled'
        ? Math.max(4, snap(shortEdge * 0.011))
        : 0;
    nodes.push({
      kind: 'device',
      id: `device-${i}`,
      role: 'device',
      box: slot.box,
      z: z++,
      screen: toImageRef(screen),
      treatment: slot.treatment,
      bezel,
      bezelColor: palette.deviceBezel,
      radius: slot.treatment === 'bare' ? 0 : Math.round(shortEdge * RADIUS_RATIO.device),
      rotation: slot.rotation,
      syntheticStatusBar: slot.treatment !== 'bare',
      shadow:
        slot.treatment === 'bare'
          ? undefined
          : { blur: Math.round(shortEdge * 0.035), opacity: 0.22, dy: Math.round(shortEdge * 0.012) },
    });
  });

  // The color text is measured against — the scrim where there is one, the
  // panel where copy sits in a block, otherwise the canvas.
  let captionGround: RGB = fillBaseColor(direction.palette.background);
  if (layout.scrim) {
    const scrimColor = mix(fillBaseColor(direction.palette.background), { r: 8, g: 8, b: 10 }, 0.55);
    nodes.push({
      kind: 'rect',
      id: 'scrim',
      role: 'scrim',
      box: layout.scrim.box,
      z: z++,
      decorative: true,
      fill: { type: 'linear', from: scrimColor, to: scrimColor, angle: 180 },
      radius: 0,
      opacity: layout.scrim.strength,
    });
    captionGround = mix(fillBaseColor(direction.palette.background), scrimColor, layout.scrim.strength);
  } else if (layout.panel) {
    captionGround = palette.panel;
  }

  const isHook = frame.role === 'hook';

  // The archetype reserved room for a support line. If this frame has no
  // second line to say, the caption takes that room back rather than floating
  // above a hole — the reserved-but-empty box is invisible to the layout
  // engine and glaring to anyone looking at the frame.
  const captionBox =
    layout.supportBox && !content.support
      ? {
          x: layout.captionBox.x,
          y: layout.captionBox.y,
          width: layout.captionBox.width,
          height: layout.supportBox.y + layout.supportBox.height - layout.captionBox.y,
        }
      : layout.captionBox;

  const captionFont = fonts.resolve({
    family: direction.type.captionFamily,
    weight: direction.type.captionWeight,
  });
  const captionText =
    direction.type.transform === 'uppercase' ? content.caption.toUpperCase() : content.caption;

  const captionFit = fitText({
    font: captionFont,
    text: captionText,
    box: captionBox,
    maxSize: plan.captionTargetSize,
    minSize: plan.captionMinSize,
    lineHeight: LINE_HEIGHT[isHook ? 'hook' : 'caption'],
    maxLines: 2,
    tracking: direction.type.letterSpacing,
  });

  nodes.push({
    kind: 'text',
    id: 'caption',
    role: 'caption',
    box: captionBox,
    z: z++,
    fit: captionFit,
    font: { family: direction.type.captionFamily, weight: direction.type.captionWeight },
    color: palette.text,
    align: layout.align,
    valign: layout.captionValign,
    transform: direction.type.transform,
    letterSpacing: direction.type.letterSpacing,
    measuredAgainst: captionGround,
  });

  if (layout.supportBox && content.support) {
    const supportFont = fonts.resolve({
      family: direction.type.supportFamily,
      weight: direction.type.supportWeight,
    });
    const supportFit = fitText({
      font: supportFont,
      text: content.support,
      box: layout.supportBox,
      maxSize: Math.round(device.height * TYPE_RATIO.support),
      minSize: Math.round(device.height * TYPE_RATIO.support * 0.85),
      lineHeight: LINE_HEIGHT.support,
      maxLines: 3,
    });
    nodes.push({
      kind: 'text',
      id: 'support',
      role: 'support',
      box: layout.supportBox,
      z: z++,
      fit: supportFit,
      font: { family: direction.type.supportFamily, weight: direction.type.supportWeight },
      color: palette.support,
      align: layout.align,
      valign: 'top',
      measuredAgainst: captionGround,
    });
  }

  const scene: Scene = {
    width: device.width,
    height: device.height,
    deviceClassId: device.id,
    background: direction.palette.background,
    nodes,
    meta: {
      index: frame.index,
      narrativeRole: frame.role,
      highImpact: frame.highImpact,
      archetype: direction.archetype,
      directionId: direction.id,
    },
  };

  // Rotation and second lines can push ink boxes into each other. Resolve here,
  // inside composition, so preflight inspects an already-clean scene and any
  // failure it reports is genuinely unresolvable.
  resolveCollisions(scene);
  return scene;
}

/** Gap between the caption block and the device, used by spacing consistency. */
export function captionToDeviceGap(layout: ArchetypeLayout): number {
  const device = layout.devices[0];
  if (!device) return SPACE.lg;
  return Math.abs(device.box.y - (layout.captionBox.y + layout.captionBox.height));
}
