/**
 * The preflight runner — the Render Guarantee.
 *
 * The behaviour that matters is not the checking, it is what happens on a
 * failure: we fix it and say what we changed. "Frame 4 caption reduced from 3
 * lines to 2 to protect legibility" is a better product than a red cross next
 * to a caption the user now has to fix themselves. Only genuinely unresolvable
 * failures block the export, and those come with a specific instruction.
 */

import { GRID, CONTRAST, LINE_HEIGHT, snap, snapDown, snapUp } from '../tokens.js';
import { contrastRatio, darken, ensureContrast, isDark, lighten } from '../color/core.js';
import { safeArea } from '../spec/play.js';
import { fitText } from '../text/fit.js';
import { compressToBudget } from '../copy/captions.js';
import {
  type DeviceNode,
  type Scene,
  type TextNode,
  contains,
  fillBaseColor,
  inkBox,
} from '../layout/types.js';
import { resolveCollisions } from '../layout/collide.js';
import { CHECKS, runChecks } from './checks.js';
import type { CheckContext, CheckResult, PreflightReport, Resolution } from './types.js';

function textNodes(scene: Scene): TextNode[] {
  return scene.nodes.filter((n): n is TextNode => n.kind === 'text');
}

function refit(node: TextNode, ctx: CheckContext, scene: Scene, maxLines: number): void {
  const font = ctx.fonts.resolve(node.font);
  const text = node.fit.lines.join(' ');
  const ratio = node.role === 'caption' ? (scene.meta.narrativeRole === 'hook' ? 'hook' : 'caption') : 'support';
  node.fit = fitText({
    font,
    text,
    box: node.box,
    maxSize: node.fit.reducedFrom ?? node.fit.fontSize,
    minSize: Math.round(scene.height * 0.032),
    lineHeight: LINE_HEIGHT[ratio],
    maxLines,
    tracking: node.letterSpacing ?? 0,
  });
}

/** Snap every box to the grid. Rotation is left alone — it is intentional. */
function fixGrid(scene: Scene, log: Resolution[]): void {
  for (const node of scene.nodes) {
    const { x, y, width, height } = node.box;
    const snapped = { x: snap(x), y: snap(y), width: snapDown(width), height: snapDown(height) };
    if (snapped.x !== x || snapped.y !== y || snapped.width !== width || snapped.height !== height) {
      node.box = snapped;
      log.push({
        frameIndex: scene.meta.index,
        checkNumber: 4,
        message: `Frame ${scene.meta.index}: ${node.id} snapped to the ${GRID}px grid.`,
      });
    }
  }
}

function fixContrast(scene: Scene, log: Resolution[]): void {
  for (const node of textNodes(scene)) {
    const ratio = contrastRatio(node.color, node.measuredAgainst);
    if (ratio >= CONTRAST.text) continue;
    const corrected = ensureContrast(node.color, node.measuredAgainst, CONTRAST.text);
    const newRatio = contrastRatio(corrected, node.measuredAgainst);
    node.color = corrected;
    log.push({
      frameIndex: scene.meta.index,
      checkNumber: 9,
      message: `Frame ${scene.meta.index}: ${node.role} color adjusted to reach ${newRatio.toFixed(2)}:1 contrast (was ${ratio.toFixed(2)}:1).`,
    });
  }
}

function fixDeviceSeparation(scene: Scene, log: Resolution[]): void {
  const ground = fillBaseColor(scene.background);
  for (const node of scene.nodes) {
    if (node.kind !== 'device' || node.treatment === 'bare') continue;
    const device = node as DeviceNode;
    if (contrastRatio(device.bezelColor, ground) >= CONTRAST.deviceSeparation) continue;

    for (let step = 1; step <= 12; step++) {
      const candidate = isDark(ground) ? lighten(ground, step * 0.05) : darken(ground, step * 0.05);
      if (contrastRatio(candidate, ground) >= CONTRAST.deviceSeparation) {
        device.bezelColor = candidate;
        log.push({
          frameIndex: scene.meta.index,
          checkNumber: 10,
          message: `Frame ${scene.meta.index}: device frame lightened to separate from the background.`,
        });
        break;
      }
    }
  }
}

function fixSafeArea(scene: Scene, ctx: CheckContext, log: Resolution[]): void {
  const safe = safeArea(ctx.device);
  for (const node of textNodes(scene)) {
    if (contains(safe, inkBox(node))) continue;

    // Snap inward, never outward: rounding to the *nearest* grid step here is
    // what would put the box back outside and leave the fixer chasing its own
    // tail across passes.
    const width = Math.min(snapDown(node.box.width), safe.width);
    const height = Math.min(snapDown(node.box.height), safe.height);
    const x = Math.min(Math.max(snapUp(node.box.x), safe.x), safe.x + safe.width - width);
    const y = Math.min(Math.max(snapUp(node.box.y), safe.y), safe.y + safe.height - height);
    const next = { x, y, width, height };

    const unchanged =
      next.x === node.box.x &&
      next.y === node.box.y &&
      next.width === node.box.width &&
      next.height === node.box.height;
    if (unchanged) {
      // The box is already as far inside as the grid allows and it still does
      // not fit. Leave it for the check to report with a real instruction
      // rather than logging a fix that changed nothing.
      continue;
    }

    node.box = next;
    refit(node, ctx, scene, node.role === 'support' ? 3 : 2);
    log.push({
      frameIndex: scene.meta.index,
      checkNumber: 3,
      message: `Frame ${scene.meta.index}: ${node.role} moved inside the safe area.`,
    });
  }
}

/**
 * Resolve overflow by shortening the copy, not by clipping it.
 *
 * We compress filler words first and only then allow an extra line, because a
 * tighter line at a larger size beats a longer one set small — frame 1 has to
 * survive being shown at thumbnail width in Play search.
 */
function fixOverflow(scene: Scene, ctx: CheckContext, log: Resolution[]): void {
  for (const node of textNodes(scene)) {
    if (node.fit.fits) continue;
    const before = node.fit.lines.length;
    const original = node.fit.lines.join(' ');
    const font = ctx.fonts.resolve(node.font);
    const minSize = Math.round(scene.height * 0.032);
    const roleKey = node.role === 'support' ? 'support' : scene.meta.narrativeRole === 'hook' ? 'hook' : 'caption';

    const baseLines = node.role === 'support' ? 3 : 2;
    // Two honest moves, in order of preference: shorten without changing the
    // meaning, then give the copy another line. Neither clips a word.
    const attempts: { text: string; maxLines: number; describe: (lines: number) => string }[] = [
      {
        text: compressToBudget(original, Math.max(8, original.length - 4)),
        maxLines: baseLines,
        describe: (lines) =>
          lines < before
            ? `Frame ${scene.meta.index}: ${node.role} reduced from ${before} lines to ${lines} to protect legibility.`
            : `Frame ${scene.meta.index}: ${node.role} shortened to fit its box without clipping.`,
      },
      {
        text: original,
        maxLines: baseLines + 1,
        describe: (lines) =>
          `Frame ${scene.meta.index}: ${node.role} set across ${lines} lines at a smaller size rather than clipping it.`,
      },
    ];

    for (const attempt of attempts) {
      const fitted = fitText({
        font,
        text: attempt.text,
        box: node.box,
        maxSize: node.fit.reducedFrom ?? node.fit.fontSize,
        minSize,
        lineHeight: LINE_HEIGHT[roleKey],
        maxLines: attempt.maxLines,
        tracking: node.letterSpacing ?? 0,
      });
      if (fitted.fits) {
        node.fit = fitted;
        log.push({
          frameIndex: scene.meta.index,
          checkNumber: 1,
          message: attempt.describe(fitted.lines.length),
        });
        break;
      }
    }
  }
}

/** Align caption boxes across the set to the most common origin. */
function fixMargins(ctx: CheckContext, log: Resolution[]): void {
  const captions = ctx.scenes
    .map((scene) => ({ scene, node: textNodes(scene).find((n) => n.role === 'caption') }))
    .filter((entry): entry is { scene: Scene; node: TextNode } => Boolean(entry.node));
  if (captions.length < 2) return;

  // Align the margin the reader sees: the left inset, and the gap to whichever
  // edge the caption is anchored to. Aligning raw y instead would drag frame
  // 1's deliberately taller copy region back to everyone else's height.
  const blockBounds = (scene: Scene) => {
    const copy = textNodes(scene).filter((n) => n.role === 'caption' || n.role === 'support');
    return {
      top: Math.min(...copy.map((n) => n.box.y)),
      bottom: Math.max(...copy.map((n) => n.box.y + n.box.height)),
    };
  };
  const edgeMargin = (scene: Scene, n: TextNode) => {
    const bounds = blockBounds(scene);
    return n.valign === 'bottom' ? scene.height - bounds.bottom : bounds.top;
  };

  const key = (scene: Scene, n: TextNode) => `${n.box.x}:${edgeMargin(scene, n)}`;
  const counts = new Map<string, number>();
  for (const { scene, node } of captions) {
    const k = key(scene, node);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const [modal] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]!;
  const [mx, mMargin] = modal.split(':').map(Number) as [number, number];

  for (const { scene, node } of captions) {
    if (node.box.x === mx && edgeMargin(scene, node) === mMargin) continue;
    const y =
      node.valign === 'bottom' ? scene.height - mMargin - node.box.height : mMargin;
    node.box = { ...node.box, x: mx, y };
    refit(node, ctx, scene, 2);
    log.push({
      frameIndex: scene.meta.index,
      checkNumber: 5,
      message: `Frame ${scene.meta.index}: caption aligned to the set's shared margin.`,
    });
  }
}

/** Aggregate per-result outcomes into a verdict per check number. */
function aggregate(results: CheckResult[]): { passed: number; warned: number; failed: number } {
  let passed = 0;
  let warned = 0;
  let failed = 0;
  for (const check of CHECKS) {
    const forCheck = results.filter((r) => r.number === check.number);
    if (forCheck.some((r) => r.status === 'fail')) failed++;
    else if (forCheck.some((r) => r.status === 'warn')) warned++;
    else passed++;
  }
  return { passed, warned, failed };
}

export interface PreflightOptions {
  /** Set false to report without changing the scenes. */
  autoResolve?: boolean;
  maxPasses?: number;
}

export function runPreflight(ctx: CheckContext, options: PreflightOptions = {}): PreflightReport {
  const autoResolve = options.autoResolve ?? true;
  const maxPasses = options.maxPasses ?? 3;
  const resolutions: Resolution[] = [];

  if (autoResolve) {
    for (let pass = 0; pass < maxPasses; pass++) {
      const before = resolutions.length;
      for (const scene of ctx.scenes) {
        fixGrid(scene, resolutions);
        fixSafeArea(scene, ctx, resolutions);
        fixOverflow(scene, ctx, resolutions);
        fixContrast(scene, resolutions);
        fixDeviceSeparation(scene, resolutions);
        const collisionLog = resolveCollisions(scene);
        for (const note of collisionLog.notes) {
          resolutions.push({ frameIndex: scene.meta.index, checkNumber: 2, message: note });
        }
      }
      fixMargins(ctx, resolutions);
      if (resolutions.length === before) break;
    }
  }

  const results = runChecks(ctx);
  const { passed, warned, failed } = aggregate(results);
  const total = CHECKS.length;
  const exportable = failed === 0;

  const headline = exportable
    ? warned > 0
      ? `Preflight: ${passed + warned}/${total} passed (${warned} with a note)`
      : `Preflight: ${passed}/${total} passed`
    : `Preflight: ${failed} check${failed === 1 ? '' : 's'} blocking export`;

  return { checks: results, resolutions, passed, warned, failed, total, exportable, headline };
}

/** Compact human-readable report for the CLI and logs. */
export function formatReport(report: PreflightReport): string {
  const lines: string[] = [report.headline, ''];
  for (const check of CHECKS) {
    const forCheck = report.checks.filter((r) => r.number === check.number);
    const status = forCheck.some((r) => r.status === 'fail')
      ? 'FAIL'
      : forCheck.some((r) => r.status === 'warn')
        ? 'WARN'
        : 'PASS';
    const mark = status === 'PASS' ? '✓' : status === 'WARN' ? '!' : '✗';
    lines.push(`  ${mark} ${String(check.number).padStart(2)}. ${check.title}`);
    if (status !== 'PASS') {
      for (const r of forCheck.filter((x) => x.status !== 'pass')) {
        lines.push(`        ${r.frameIndex ? `Frame ${r.frameIndex}: ` : ''}${r.detail}`);
        if (r.fixInstruction) lines.push(`        → ${r.fixInstruction}`);
      }
    }
  }
  if (report.resolutions.length > 0) {
    lines.push('', `  Auto-resolved (${report.resolutions.length}):`);
    for (const r of report.resolutions) lines.push(`    · ${r.message}`);
  }
  return lines.join('\n');
}
