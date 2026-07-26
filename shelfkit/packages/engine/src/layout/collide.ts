/**
 * Collision detection and auto-resolution.
 *
 * Archetypes place disjoint regions, so a well-formed scene starts clean.
 * Collisions appear at the edges of the system — a rotated device whose ink
 * box grows past its layout box, a caption that needed a second line, a
 * user-edited element nudged too far. This module finds those and fixes them
 * rather than exporting them.
 */

import { GRID } from '../tokens.js';
import {
  type Box,
  type DeviceNode,
  type Scene,
  type SceneNode,
  inkBox,
  intersects,
} from './types.js';

export interface Collision {
  a: string;
  b: string;
  aRole: string;
  bRole: string;
  overlap: Box;
  /** Overlapping area as a fraction of the smaller node's ink area. */
  severity: number;
}

/**
 * Overlaps below this fraction of the smaller node are treated as touching,
 * not colliding — anti-aliased edges and rounded corners routinely produce a
 * pixel of contact that no viewer will ever read as a defect.
 */
const TOLERANCE_RATIO = 0.004;

function overlapBox(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

function area(box: Box): number {
  return Math.max(0, box.width) * Math.max(0, box.height);
}

/** Nodes that participate in collision detection. */
function solidNodes(scene: Scene): SceneNode[] {
  return scene.nodes.filter((n) => !n.decorative && n.role !== 'background' && n.role !== 'scrim');
}

export function detectCollisions(scene: Scene): Collision[] {
  const nodes = solidNodes(scene);
  const collisions: Collision[] = [];

  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!;
      const b = nodes[j]!;
      const boxA = inkBox(a);
      const boxB = inkBox(b);
      if (!intersects(boxA, boxB)) continue;

      const overlap = overlapBox(boxA, boxB);
      const smaller = Math.min(area(boxA), area(boxB));
      const severity = smaller > 0 ? area(overlap) / smaller : 0;
      if (severity <= TOLERANCE_RATIO) continue;

      collisions.push({
        a: a.id,
        b: b.id,
        aRole: a.role,
        bRole: b.role,
        overlap,
        severity,
      });
    }
  }
  return collisions;
}

function scaleDevice(node: DeviceNode, factor: number): void {
  const cx = node.box.x + node.box.width / 2;
  const cy = node.box.y + node.box.height / 2;
  const width = Math.max(GRID * 8, Math.round((node.box.width * factor) / GRID) * GRID);
  const height = Math.max(GRID * 8, Math.round((node.box.height * factor) / GRID) * GRID);
  node.box = {
    x: Math.round((cx - width / 2) / GRID) * GRID,
    y: Math.round((cy - height / 2) / GRID) * GRID,
    width,
    height,
  };
}

export interface ResolutionLog {
  resolved: boolean;
  notes: string[];
  remaining: Collision[];
}

/**
 * Resolve collisions by shrinking devices toward their own centres.
 *
 * Devices give way, text never does: shrinking a device costs a little
 * presence, while shrinking or moving a caption costs legibility, which is the
 * thing we promised not to trade. Where no device is involved the collision is
 * reported unresolved so preflight can block rather than guess.
 */
export function resolveCollisions(scene: Scene, maxPasses = 6): ResolutionLog {
  const notes: string[] = [];

  for (let pass = 0; pass < maxPasses; pass++) {
    const collisions = detectCollisions(scene);
    if (collisions.length === 0) {
      return { resolved: true, notes, remaining: [] };
    }

    let acted = false;
    for (const collision of collisions) {
      const nodes = scene.nodes.filter((n) => n.id === collision.a || n.id === collision.b);
      const device = nodes.find((n): n is DeviceNode => n.kind === 'device' && n.treatment !== 'bare');
      if (!device) continue;

      const before = device.box.height;
      scaleDevice(device, 0.94);
      notes.push(
        `Frame ${scene.meta.index}: device reduced from ${before}px to ${device.box.height}px tall to clear an overlap with the ${
          collision.aRole === 'device' ? collision.bRole : collision.aRole
        }.`,
      );
      acted = true;
    }

    if (!acted) break;
  }

  const remaining = detectCollisions(scene);
  return { resolved: remaining.length === 0, notes, remaining };
}
