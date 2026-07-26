/**
 * The fourteen checks.
 *
 * Each one exists because it is a documented failure in this category: ratios
 * that Play rejected after a full day of work, captions clipped mid-word,
 * missing CJK glyphs that silently ruined a localised set, exports that "did
 * not come out as expected". A quality promise nobody can verify is marketing;
 * this list is the same promise made checkable.
 */

import { GRID } from '../tokens.js';
import { CONTRAST, LINE_LENGTH } from '../tokens.js';
import { contrastRatio } from '../color/core.js';
import {
  SCREENSHOT_RULES,
  safeArea,
  validateFrameCount,
  validateScreenshotDimensions,
} from '../spec/play.js';
import {
  type DeviceNode,
  type Scene,
  type TextNode,
  contains,
  fillBaseColor,
  inkBox,
} from '../layout/types.js';
import { detectCollisions } from '../layout/collide.js';
import type { Check, CheckContext, CheckResult } from './types.js';

function textNodes(scene: Scene): TextNode[] {
  return scene.nodes.filter((n): n is TextNode => n.kind === 'text');
}

function deviceNodes(scene: Scene): DeviceNode[] {
  return scene.nodes.filter((n): n is DeviceNode => n.kind === 'device');
}

function result(
  check: Pick<Check, 'number' | 'id' | 'group' | 'title'>,
  status: CheckResult['status'],
  detail: string,
  frameIndex: number | null,
  fixInstruction?: string,
): CheckResult {
  return { ...check, status, detail, frameIndex, ...(fixInstruction ? { fixInstruction } : {}) };
}

// ---------------------------------------------------------------- layout (5)

const overflow: Check = {
  number: 1,
  id: 'text-overflow',
  group: 'layout',
  title: 'No text overflow or clipping',
  scope: 'frame',
  run(_ctx, scene) {
    if (!scene) return [];
    const bad = textNodes(scene).filter((n) => !n.fit.fits || n.fit.height > n.box.height + 0.5);
    if (bad.length === 0) {
      return [result(overflow, 'pass', 'Every caption fits its box at a legible size.', scene.meta.index)];
    }
    return bad.map((n) =>
      result(
        overflow,
        'fail',
        n.fit.note ?? `${n.role} does not fit its box.`,
        scene.meta.index,
        'Shorten this caption, or switch to a layout that gives copy more room.',
      ),
    );
  },
};

const collision: Check = {
  number: 2,
  id: 'collision',
  group: 'layout',
  title: 'No element collision',
  scope: 'frame',
  run(_ctx, scene) {
    if (!scene) return [];
    const collisions = detectCollisions(scene);
    if (collisions.length === 0) {
      return [result(collision, 'pass', 'No elements overlap.', scene.meta.index)];
    }
    return collisions.map((c) =>
      result(
        collision,
        'fail',
        `${c.aRole} overlaps ${c.bRole} across ${Math.round(c.severity * 100)}% of the smaller element.`,
        scene.meta.index,
        'Reduce the device size or move the caption block.',
      ),
    );
  },
};

const safeAreaCheck: Check = {
  number: 3,
  id: 'safe-area',
  group: 'layout',
  title: 'Elements inside safe area',
  scope: 'frame',
  run(ctx, scene) {
    if (!scene) return [];
    const safe = safeArea(ctx.device);
    // Only copy is held to the safe area. Imagery is allowed — often meant —
    // to bleed past it; a clipped word is a defect, a cropped device is a
    // composition.
    const outside = textNodes(scene).filter((n) => !contains(safe, inkBox(n)));
    if (outside.length === 0) {
      return [
        result(
          safeAreaCheck,
          'pass',
          `All copy sits inside the ${Math.round(ctx.device.safeAreaRatio * 100)}% safe area.`,
          scene.meta.index,
        ),
      ];
    }
    return outside.map((n) =>
      result(
        safeAreaCheck,
        'fail',
        `${n.role} extends past the safe area and may be cropped on some Play surfaces.`,
        scene.meta.index,
        'Move the caption block inside the safe area.',
      ),
    );
  },
};

const gridAlignment: Check = {
  number: 4,
  id: 'grid',
  group: 'layout',
  title: `Grid alignment (${GRID}px)`,
  scope: 'frame',
  run(_ctx, scene) {
    if (!scene) return [];
    const offGrid = scene.nodes.filter((n) => {
      if (n.kind === 'device' && n.rotation) return false; // rotation is intentional
      const { x, y, width, height } = n.box;
      return [x, y, width, height].some((v) => Math.abs(v - Math.round(v / GRID) * GRID) > 0.5);
    });
    if (offGrid.length === 0) {
      return [result(gridAlignment, 'pass', `Every element sits on the ${GRID}px grid.`, scene.meta.index)];
    }
    return [
      result(
        gridAlignment,
        'fail',
        `${offGrid.length} element${offGrid.length === 1 ? '' : 's'} off the ${GRID}px grid: ${offGrid.map((n) => n.id).join(', ')}.`,
        scene.meta.index,
        'Snap the element to the grid.',
      ),
    ];
  },
};

const consistentMargins: Check = {
  number: 5,
  id: 'consistent-margins',
  group: 'layout',
  title: 'Consistent margins across the set',
  scope: 'set',
  run(ctx) {
    const lefts = new Set<number>();
    const anchored = new Set<number>();
    for (const scene of ctx.scenes) {
      const copy = textNodes(scene).filter((n) => n.role === 'caption' || n.role === 'support');
      const caption = copy.find((n) => n.role === 'caption');
      if (!caption) continue;
      lefts.add(caption.box.x);
      // Measure the copy block as a whole, against the edge it is anchored to.
      // Frame 1 gets a taller copy region than the rest of the set, and only
      // some frames carry a support line — what a reader actually perceives as
      // "the margin" is the gap from the block's outer edge to the frame edge,
      // and that is what has to stay constant.
      const top = Math.min(...copy.map((n) => n.box.y));
      const bottom = Math.max(...copy.map((n) => n.box.y + n.box.height));
      anchored.add(caption.valign === 'bottom' ? scene.height - bottom : top);
    }
    // More than one caption margin across a set is what makes an otherwise
    // fine set look homemade when the frames are viewed side by side.
    if (lefts.size <= 1 && anchored.size <= 1) {
      return [
        result(
          consistentMargins,
          'pass',
          `Caption margins identical across all ${ctx.scenes.length} frames.`,
          null,
        ),
      ];
    }
    return [
      result(
        consistentMargins,
        'fail',
        `Caption margins vary across the set (${lefts.size} left margin${lefts.size === 1 ? '' : 's'}, ${anchored.size} edge margin${anchored.size === 1 ? '' : 's'}).`,
        null,
        'Use one layout archetype across the set, or align the caption boxes.',
      ),
    ];
  },
};

// ------------------------------------------------------------ typography (3)

const glyphCoverage: Check = {
  number: 6,
  id: 'font-fallback',
  group: 'typography',
  title: 'No font fallback',
  scope: 'frame',
  run(ctx, scene) {
    if (!scene) return [];
    const problems: CheckResult[] = [];
    for (const node of textNodes(scene)) {
      const font = ctx.fonts.resolve(node.font);
      const missing = font.missingGlyphs(node.fit.lines.join(' '));
      if (missing.length > 0) {
        problems.push(
          result(
            glyphCoverage,
            'fail',
            `${node.font.family} has no glyph for ${missing.map((c) => `"${c}"`).join(', ')} — these would export as empty boxes.`,
            scene.meta.index,
            `Pick a font that covers this script, or rewrite the caption without ${missing.join(', ')}.`,
          ),
        );
      }
    }
    if (problems.length > 0) return problems;
    return [
      result(
        glyphCoverage,
        'pass',
        'Every glyph in this frame exists in the embedded font.',
        scene.meta.index,
      ),
    ];
  },
};

const legibleSize: Check = {
  number: 7,
  id: 'thumbnail-legibility',
  group: 'typography',
  title: 'Legible at thumbnail size',
  scope: 'frame',
  run(_ctx, scene) {
    if (!scene) return [];
    const floor = scene.height * 0.032;
    const tooSmall = textNodes(scene).filter((n) => n.role === 'caption' && n.fit.fontSize < floor - 0.5);
    if (tooSmall.length === 0) {
      const caption = textNodes(scene).find((n) => n.role === 'caption');
      const pct = caption ? ((caption.fit.fontSize / scene.height) * 100).toFixed(1) : '—';
      return [
        result(
          legibleSize,
          'pass',
          `Caption set at ${pct}% of frame height (floor is 3.2%).`,
          scene.meta.index,
        ),
      ];
    }
    return tooSmall.map((n) =>
      result(
        legibleSize,
        'fail',
        `Caption is ${((n.fit.fontSize / scene.height) * 100).toFixed(1)}% of frame height — below the 3.2% floor, it will not read in Play search results.`,
        scene.meta.index,
        'Shorten the caption so it can be set larger.',
      ),
    );
  },
};

const lineLength: Check = {
  number: 8,
  id: 'line-length',
  group: 'typography',
  title: 'Readable line length',
  scope: 'frame',
  run(_ctx, scene) {
    if (!scene) return [];
    const issues: CheckResult[] = [];
    for (const node of textNodes(scene)) {
      // A short final line is a normal rag, not a defect — only measure lines
      // that the wrap actually filled.
      const measured = node.fit.lines.slice(0, Math.max(1, node.fit.lines.length - 1));
      for (const line of node.fit.lines) {
        if (line.length > LINE_LENGTH.max) {
          issues.push(
            result(
              lineLength,
              'warn',
              `A ${node.role} line runs to ${line.length} characters; ${LINE_LENGTH.max} is the readable ceiling.`,
              scene.meta.index,
            ),
          );
        }
      }
      for (const line of measured) {
        if (node.fit.lines.length > 1 && line.length < LINE_LENGTH.min) {
          issues.push(
            result(
              lineLength,
              'warn',
              `A ${node.role} line breaks after only ${line.length} characters.`,
              scene.meta.index,
            ),
          );
        }
      }
    }
    if (issues.length > 0) return issues;
    return [result(lineLength, 'pass', 'Line lengths inside readable bounds.', scene.meta.index)];
  },
};

// ----------------------------------------------------------------- color (2)

const textContrast: Check = {
  number: 9,
  id: 'text-contrast',
  group: 'color',
  title: `Text contrast >= ${CONTRAST.text}:1`,
  scope: 'frame',
  run(_ctx, scene) {
    if (!scene) return [];
    const failures: CheckResult[] = [];
    let lowest = Infinity;
    for (const node of textNodes(scene)) {
      const ratio = contrastRatio(node.color, node.measuredAgainst);
      lowest = Math.min(lowest, ratio);
      if (ratio < CONTRAST.text) {
        failures.push(
          result(
            textContrast,
            'fail',
            `${node.role} sits at ${ratio.toFixed(2)}:1 against its background — below WCAG AA (${CONTRAST.text}:1).`,
            scene.meta.index,
            'Darken or lighten the caption color.',
          ),
        );
      }
    }
    if (failures.length > 0) return failures;
    return [
      result(
        textContrast,
        'pass',
        `Lowest text contrast ${Number.isFinite(lowest) ? lowest.toFixed(2) : '—'}:1.`,
        scene.meta.index,
      ),
    ];
  },
};

const deviceSeparation: Check = {
  number: 10,
  id: 'device-separation',
  group: 'color',
  title: `Device separates from background >= ${CONTRAST.deviceSeparation}:1`,
  scope: 'frame',
  run(_ctx, scene) {
    if (!scene) return [];
    const ground = fillBaseColor(scene.background);
    const framed = deviceNodes(scene).filter((n) => n.treatment !== 'bare');
    if (framed.length === 0) {
      return [
        result(deviceSeparation, 'pass', 'No framed device in this frame — nothing to separate.', scene.meta.index),
      ];
    }
    const failures = framed
      .map((n) => ({ node: n, ratio: contrastRatio(n.bezelColor, ground) }))
      .filter((x) => x.ratio < CONTRAST.deviceSeparation);
    if (failures.length === 0) {
      const best = Math.min(...framed.map((n) => contrastRatio(n.bezelColor, ground)));
      return [
        result(deviceSeparation, 'pass', `Device frame separates at ${best.toFixed(2)}:1.`, scene.meta.index),
      ];
    }
    return failures.map((f) =>
      result(
        deviceSeparation,
        'fail',
        `Device frame sits at ${f.ratio.toFixed(2)}:1 against the background and will read as floating.`,
        scene.meta.index,
        'Adjust the device frame color or the background.',
      ),
    );
  },
};

// ------------------------------------------------------------ store spec (4)

const dimensions: Check = {
  number: 11,
  id: 'dimensions',
  group: 'store-spec',
  title: 'Dimensions valid for Play',
  scope: 'frame',
  run(ctx, scene) {
    if (!scene) return [];
    const verdict = validateScreenshotDimensions(scene.width, scene.height);
    if (!verdict.valid) {
      return verdict.failures.map((f) =>
        result(dimensions, 'fail', f, scene.meta.index, 'Export at a supported canvas size.'),
      );
    }
    const matchesClass = scene.width === ctx.device.width && scene.height === ctx.device.height;
    return [
      result(
        dimensions,
        'pass',
        `${scene.width}x${scene.height} — inside Play's 1:2 to 2:1 range${matchesClass ? ` and the recommended size for ${ctx.device.label}` : ''}.`,
        scene.meta.index,
      ),
    ];
  },
};

const resolutionQuality: Check = {
  number: 12,
  id: 'resolution-quality',
  group: 'store-spec',
  title: 'Resolution meets quality floor',
  scope: 'frame',
  run(_ctx, scene) {
    if (!scene) return [];
    const shortEdge = Math.min(scene.width, scene.height);
    if (shortEdge >= SCREENSHOT_RULES.qualityFloorShortEdge) {
      return [result(resolutionQuality, 'pass', `Shortest edge ${shortEdge}px.`, scene.meta.index)];
    }
    // Warn, never block: Play's hard floor is 320px and this is our standard,
    // not Google's. Blocking on our own opinion would be the kind of thing we
    // criticise the incumbents for.
    return [
      result(
        resolutionQuality,
        'warn',
        `Shortest edge is ${shortEdge}px. Play accepts it, but below ${SCREENSHOT_RULES.qualityFloorShortEdge}px it will look soft on modern devices.`,
        scene.meta.index,
      ),
    ];
  },
};

const fileFormat: Check = {
  number: 13,
  id: 'format',
  group: 'store-spec',
  title: 'Format and color profile',
  scope: 'set',
  run(ctx) {
    const problems: string[] = [];
    if (!SCREENSHOT_RULES.formats.includes(ctx.target.format)) {
      problems.push(`${ctx.target.format} is not accepted; Play takes JPEG or 24-bit PNG.`);
    }
    if (ctx.target.hasAlpha) {
      problems.push('Export carries an alpha channel; Play rejects screenshots with transparency.');
    }
    if (ctx.target.colorProfile !== 'srgb') {
      problems.push(`Color profile is ${ctx.target.colorProfile}; Play surfaces assume sRGB.`);
    }
    if (problems.length > 0) {
      return problems.map((p) =>
        result(fileFormat, 'fail', p, null, 'Re-export as sRGB JPEG or 24-bit PNG with no alpha.'),
      );
    }
    return [
      result(
        fileFormat,
        'pass',
        `${ctx.target.format === 'jpeg' ? 'JPEG' : '24-bit PNG'}, sRGB, no alpha channel.`,
        null,
      ),
    ];
  },
};

const frameCount: Check = {
  number: 14,
  id: 'frame-count',
  group: 'store-spec',
  title: 'Frame count valid',
  scope: 'set',
  run(ctx) {
    const verdict = validateFrameCount(ctx.scenes.length);
    if (verdict.overLimit || !verdict.publishable) {
      return [
        result(
          frameCount,
          'fail',
          verdict.message,
          null,
          verdict.overLimit
            ? `Remove ${ctx.scenes.length - SCREENSHOT_RULES.maxCount} frame(s).`
            : `Add ${SCREENSHOT_RULES.minCount - ctx.scenes.length} more frame(s).`,
        ),
      ];
    }
    return [result(frameCount, verdict.recommended ? 'pass' : 'warn', verdict.message, null)];
  },
};

export const CHECKS: Check[] = [
  overflow,
  collision,
  safeAreaCheck,
  gridAlignment,
  consistentMargins,
  glyphCoverage,
  legibleSize,
  lineLength,
  textContrast,
  deviceSeparation,
  dimensions,
  resolutionQuality,
  fileFormat,
  frameCount,
];

export const CHECK_COUNT = CHECKS.length;

export function runChecks(ctx: CheckContext): CheckResult[] {
  const results: CheckResult[] = [];
  for (const check of CHECKS) {
    if (check.scope === 'set') {
      results.push(...check.run(ctx, null));
    } else {
      for (const scene of ctx.scenes) {
        results.push(...check.run(ctx, scene));
      }
    }
  }
  return results;
}
