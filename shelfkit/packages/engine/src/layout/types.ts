/**
 * The scene graph.
 *
 * A Scene is a fully-resolved description of one exported frame: every node
 * has a final pixel box, every text node carries the solved line breaks and
 * size. Nothing downstream re-measures or re-flows — the renderer only draws,
 * and preflight only inspects. That separation is what makes the render
 * deterministic and the guarantee checkable.
 */

import type { RGB } from '../color/core.js';
import type { Box, FitResult } from '../text/fit.js';
import type { FontSpec } from '../text/font.js';

export type { Box };

export type Fill =
  | { type: 'solid'; color: RGB }
  | { type: 'linear'; from: RGB; to: RGB; angle: number };

/** A decoded raster with known dimensions. */
export interface ImageRef {
  id: string;
  data: Buffer;
  width: number;
  height: number;
}

export type NodeRole =
  | 'background'
  | 'panel'
  | 'device'
  | 'caption'
  | 'support'
  | 'badge'
  | 'scrim'
  | 'logo';

interface NodeBase {
  id: string;
  role: NodeRole;
  box: Box;
  /** Paint order, ascending. */
  z: number;
  /**
   * Nodes that are meant to sit behind others — scrims, panels, backgrounds.
   * Collision detection skips these, so an intentional layering never reports
   * as a defect.
   */
  decorative?: boolean;
}

export interface RectNode extends NodeBase {
  kind: 'rect';
  fill: Fill;
  radius: number;
  opacity?: number;
}

export interface ImageNode extends NodeBase {
  kind: 'image';
  image: ImageRef;
  fit: 'cover' | 'contain';
  radius: number;
  opacity?: number;
}

export type DeviceTreatment = 'framed' | 'cropped-bleed' | 'angled' | 'bare';

export interface DeviceNode extends NodeBase {
  kind: 'device';
  screen: ImageRef;
  treatment: DeviceTreatment;
  /** Bezel thickness in px. Zero for bare/cropped treatments. */
  bezel: number;
  bezelColor: RGB;
  radius: number;
  /** Degrees, clockwise, about the node's centre. */
  rotation: number;
  /** Replace the captured status bar with a clean synthetic one (F2). */
  syntheticStatusBar: boolean;
  shadow?: { blur: number; opacity: number; dy: number };
}

export interface TextNode extends NodeBase {
  kind: 'text';
  /** The solved fit — lines, size, measured extents. */
  fit: FitResult;
  font: FontSpec;
  color: RGB;
  align: 'left' | 'center' | 'right';
  /** Vertical placement of the block inside its box. */
  valign: 'top' | 'middle' | 'bottom';
  transform?: 'none' | 'uppercase';
  letterSpacing?: number;
  /** The fill this text is measured against for contrast (preflight check 9). */
  measuredAgainst: RGB;
}

export type SceneNode = RectNode | ImageNode | DeviceNode | TextNode;

export interface SceneMeta {
  /** Which frame in the narrative this is, 1-based. */
  index: number;
  /** Narrative role assigned by F5. */
  narrativeRole: string;
  /** Frames 1-3 carry ~70% of conversion weight and are marked as such. */
  highImpact: boolean;
  archetype: string;
  directionId: string;
  variantId?: string;
}

export interface Scene {
  width: number;
  height: number;
  deviceClassId: string;
  background: Fill;
  nodes: SceneNode[];
  meta: SceneMeta;
}

/** The dominant flat color of a fill — what contrast checks compare against. */
export function fillBaseColor(fill: Fill): RGB {
  if (fill.type === 'solid') return fill.color;
  return {
    r: (fill.from.r + fill.to.r) / 2,
    g: (fill.from.g + fill.to.g) / 2,
    b: (fill.from.b + fill.to.b) / 2,
  };
}

export function boxRight(box: Box): number {
  return box.x + box.width;
}

export function boxBottom(box: Box): number {
  return box.y + box.height;
}

export function intersects(a: Box, b: Box, tolerance = 0): boolean {
  return (
    a.x < boxRight(b) - tolerance &&
    boxRight(a) - tolerance > b.x &&
    a.y < boxBottom(b) - tolerance &&
    boxBottom(a) - tolerance > b.y
  );
}

export function contains(outer: Box, inner: Box, tolerance = 0.5): boolean {
  return (
    inner.x >= outer.x - tolerance &&
    inner.y >= outer.y - tolerance &&
    boxRight(inner) <= boxRight(outer) + tolerance &&
    boxBottom(inner) <= boxBottom(outer) + tolerance
  );
}

/** The box a text node's glyphs actually occupy, after align and valign. */
export function textInkBox(node: TextNode): Box {
  const { box, fit, align, valign } = node;
  const width = Math.min(fit.width, box.width);
  const height = Math.min(fit.height, box.height);

  let x = box.x;
  if (align === 'center') x = box.x + (box.width - width) / 2;
  else if (align === 'right') x = box.x + box.width - width;

  let y = box.y;
  if (valign === 'middle') y = box.y + (box.height - height) / 2;
  else if (valign === 'bottom') y = box.y + box.height - height;

  return { x, y, width, height };
}

/** The box a device node occupies once rotation is accounted for. */
export function deviceInkBox(node: DeviceNode): Box {
  if (!node.rotation) return node.box;
  const rad = (Math.abs(node.rotation) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const w = node.box.width * cos + node.box.height * sin;
  const h = node.box.width * sin + node.box.height * cos;
  return {
    x: node.box.x + (node.box.width - w) / 2,
    y: node.box.y + (node.box.height - h) / 2,
    width: w,
    height: h,
  };
}

/** Ink box for any node — the geometry every check and the renderer agree on. */
export function inkBox(node: SceneNode): Box {
  if (node.kind === 'text') return textInkBox(node);
  if (node.kind === 'device') return deviceInkBox(node);
  return node.box;
}
