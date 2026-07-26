/**
 * Feature graphic composition (F10).
 *
 * Built from the same CreativeDirection the screenshots were built from, and
 * composed into the same Scene graph, so it goes through the same text-fit
 * solver, the same outlined-path renderer and the same collision resolution.
 * That is the whole point of the feature: a feature graphic that does not look
 * like the screenshots it sits above is the coherence problem this product
 * exists to solve, one asset later.
 */

import type { AppScreen, Brief } from '../brief.js';
import { FEATURE_GRAPHIC_SPEC, featureGraphicSafeAreas } from '../spec/play.js';
import { LINE_HEIGHT, RADIUS_RATIO, SPACE, snap, snapDown } from '../tokens.js';
import type { RGB } from '../color/core.js';
import { fitText, type Box } from '../text/fit.js';
import type { FontRegistry } from '../text/font.js';
import type { CreativeDirection } from '../direction/generate.js';
import { resolveCollisions } from '../layout/collide.js';
import { type ImageRef, type Scene, type SceneNode, fillBaseColor } from '../layout/types.js';
import { compress } from '../copy/captions.js';

export type FeatureLayout = 'logo-led' | 'benefit-led' | 'screenshot-led';

export const FEATURE_LAYOUTS: FeatureLayout[] = ['logo-led', 'benefit-led', 'screenshot-led'];

export const FEATURE_LAYOUT_LABELS: Record<FeatureLayout, string> = {
  'logo-led': 'Logo-led',
  'benefit-led': 'Benefit-led',
  'screenshot-led': 'Screenshot-led',
};

export interface ComposeFeatureGraphicOptions {
  brief: Brief;
  direction: CreativeDirection;
  fonts: FontRegistry;
  layout: FeatureLayout;
  /** Required by the screenshot-led layout. */
  screen?: AppScreen;
  /** A rendered icon, required by the logo-led layout. */
  icon?: Buffer;
}

export interface ComposedFeatureGraphic {
  scene: Scene;
  layout: FeatureLayout;
  /** Notes worth surfacing — e.g. a layout that fell back for want of an asset. */
  notes: string[];
}

const { width: W, height: H } = FEATURE_GRAPHIC_SPEC;

/** Headline size as a fraction of height, per layout. */
const HEADLINE_RATIO: Record<FeatureLayout, number> = {
  'logo-led': 0.13,
  'benefit-led': 0.155,
  'screenshot-led': 0.135,
};

function textNode(
  id: string,
  role: 'caption' | 'support',
  box: Box,
  text: string,
  size: number,
  minSize: number,
  maxLines: number,
  color: RGB,
  ground: RGB,
  direction: CreativeDirection,
  fonts: FontRegistry,
  z: number,
  align: 'left' | 'center',
): SceneNode {
  const family = role === 'caption' ? direction.type.captionFamily : direction.type.supportFamily;
  const weight = role === 'caption' ? direction.type.captionWeight : direction.type.supportWeight;
  const font = fonts.resolve({ family, weight });
  const tracking = role === 'caption' ? direction.type.letterSpacing : 0;
  const content = role === 'caption' && direction.type.transform === 'uppercase' ? text.toUpperCase() : text;

  return {
    kind: 'text',
    id,
    role,
    box,
    z,
    fit: fitText({
      font,
      text: content,
      box,
      maxSize: size,
      minSize,
      lineHeight: LINE_HEIGHT[role === 'caption' ? 'hook' : 'support'],
      maxLines,
      tracking,
    }),
    font: { family, weight },
    color,
    align,
    valign: 'middle',
    ...(role === 'caption' ? { transform: direction.type.transform, letterSpacing: tracking } : {}),
    measuredAgainst: ground,
  };
}

export function composeFeatureGraphic(
  options: ComposeFeatureGraphicOptions,
): ComposedFeatureGraphic {
  const { brief, direction, fonts } = options;
  const { safe, cropSafe } = featureGraphicSafeAreas();
  const palette = direction.palette;
  const ground = fillBaseColor(palette.background);
  const notes: string[] = [];

  // Fall back rather than fail: a missing asset should downgrade the layout,
  // not block the export of an asset the user needs today.
  let layout = options.layout;
  if (layout === 'screenshot-led' && !options.screen) {
    layout = 'benefit-led';
    notes.push('Screenshot-led needs an app screen; fell back to the benefit-led layout.');
  }
  if (layout === 'logo-led' && !options.icon) {
    layout = 'benefit-led';
    notes.push('Logo-led needs a generated icon; fell back to the benefit-led layout.');
  }

  const nodes: SceneNode[] = [];
  let z = 0;

  nodes.push({
    kind: 'rect',
    id: 'background',
    role: 'background',
    box: { x: 0, y: 0, width: W, height: H },
    z: z++,
    decorative: true,
    fill: palette.background,
    radius: 0,
  });

  const headlineSize = Math.round(H * HEADLINE_RATIO[layout]);
  const minHeadline = Math.round(H * FEATURE_GRAPHIC_SPEC.minHeadlineRatio);
  const supportSize = Math.round(H * 0.058);

  if (layout === 'logo-led') {
    const markSize = snap(H * 0.32);
    const stackTop = snap(H * 0.16);
    nodes.push({
      kind: 'image',
      id: 'logo',
      role: 'logo',
      box: { x: snap(W / 2 - markSize / 2), y: stackTop, width: markSize, height: markSize },
      z: z++,
      image: {
        id: 'icon',
        data: options.icon!,
        width: markSize,
        height: markSize,
      } satisfies ImageRef,
      fit: 'contain',
      radius: Math.round(markSize * RADIUS_RATIO.device),
    });

    const nameBox: Box = {
      x: cropSafe.x,
      y: stackTop + markSize + SPACE.md,
      width: cropSafe.width,
      height: snapDown(H * 0.16),
    };
    nodes.push(
      textNode('headline', 'caption', nameBox, brief.appName, headlineSize, minHeadline, 1, palette.text, ground, direction, fonts, z++, 'center'),
    );

    if (brief.valueProp) {
      const supportBox: Box = {
        x: cropSafe.x,
        y: nameBox.y + nameBox.height + SPACE.xs,
        width: cropSafe.width,
        height: snapDown(H * 0.12),
      };
      nodes.push(
        textNode('support', 'support', supportBox, compress(brief.valueProp, 60).text, supportSize, Math.round(supportSize * 0.8), 2, palette.support, ground, direction, fonts, z++, 'center'),
      );
    }
  } else if (layout === 'benefit-led') {
    const headline = brief.valueProp || brief.appName;
    const hasSupport = Boolean(brief.valueProp && brief.audience);
    const headlineHeight = snapDown(H * (hasSupport ? 0.4 : 0.5));

    const headlineBox: Box = {
      x: cropSafe.x,
      y: snap(H * 0.2),
      width: cropSafe.width,
      height: headlineHeight,
    };
    nodes.push(
      textNode('headline', 'caption', headlineBox, headline, headlineSize, minHeadline, 2, palette.text, ground, direction, fonts, z++, 'left'),
    );

    if (hasSupport) {
      nodes.push(
        textNode(
          'support',
          'support',
          {
            x: cropSafe.x,
            y: headlineBox.y + headlineHeight + SPACE.xs,
            width: cropSafe.width,
            height: snapDown(H * 0.12),
          },
          compress(`For ${brief.audience}`, 60).text,
          supportSize,
          Math.round(supportSize * 0.8),
          1,
          palette.support,
          ground,
          direction,
          fonts,
          z++,
          'left',
        ),
      );
    }
  } else {
    // screenshot-led: copy on the left, the app itself running off the right
    // edge. The bleed is deliberate — a contained device at this height would
    // be too small to read as a real product.
    const screen = options.screen!;
    const aspect = screen.width / screen.height;
    const deviceHeight = snap(H * 1.22);
    const deviceWidth = snapDown(deviceHeight * aspect);
    // Sit the device near the right edge. A wide right margin next to a device
    // that bleeds off the bottom reads as a mistake rather than a crop.
    const deviceX = snap(W - deviceWidth - SPACE.md);

    nodes.push({
      kind: 'device',
      id: 'device',
      role: 'device',
      box: { x: deviceX, y: snap(H * 0.12), width: deviceWidth, height: deviceHeight },
      z: z++,
      screen: { id: screen.id, data: screen.data, width: screen.width, height: screen.height },
      treatment: 'framed',
      bezel: Math.max(4, snap(H * 0.014)),
      bezelColor: palette.deviceBezel,
      radius: Math.round(Math.min(deviceWidth, deviceHeight) * RADIUS_RATIO.device),
      rotation: 0,
      syntheticStatusBar: true,
      shadow: { blur: Math.round(H * 0.06), opacity: 0.24, dy: Math.round(H * 0.02) },
    });

    const textWidth = snapDown(deviceX - cropSafe.x - SPACE.lg);
    const headlineHeight = snapDown(H * 0.4);
    const headlineBox: Box = {
      x: cropSafe.x,
      // Centre the copy against the canvas rather than the safe area, so it
      // sits level with the device instead of riding above it.
      y: snap((H - headlineHeight) / 2),
      width: textWidth,
      height: headlineHeight,
    };
    nodes.push(
      textNode('headline', 'caption', headlineBox, brief.valueProp || brief.appName, headlineSize, minHeadline, 3, palette.text, ground, direction, fonts, z++, 'left'),
    );
  }

  const scene: Scene = {
    width: W,
    height: H,
    deviceClassId: 'feature-graphic',
    background: palette.background,
    nodes,
    meta: {
      index: 0,
      narrativeRole: 'feature-graphic',
      highImpact: true,
      archetype: layout,
      directionId: direction.id,
    },
  };

  const collisions = resolveCollisions(scene);
  notes.push(...collisions.notes);

  return { scene, layout, notes };
}
