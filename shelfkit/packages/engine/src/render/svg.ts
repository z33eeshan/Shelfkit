/**
 * Scene → SVG.
 *
 * Two properties make this the renderer the Render Guarantee needs:
 *
 * - All text is emitted as outlined paths, so the rasterizer never resolves a
 *   font, never substitutes one, and never re-wraps. The lines the solver
 *   measured are the lines that get drawn, on any machine.
 * - All imagery is resized to its exact destination box before embedding, so
 *   scaling is decided here rather than by the rasterizer's fit heuristics.
 */

import sharp from 'sharp';
import { type RGB, mix, toHex } from '../color/core.js';
import type { FontRegistry } from '../text/font.js';
import {
  type DeviceNode,
  type Fill,
  type ImageNode,
  type RectNode,
  type Scene,
  type SceneNode,
  type TextNode,
} from '../layout/types.js';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fillRef(fill: Fill, id: string): { attr: string; def: string } {
  if (fill.type === 'solid') return { attr: toHex(fill.color), def: '' };
  const rad = ((fill.angle - 90) * Math.PI) / 180;
  const x1 = 50 - Math.cos(rad) * 50;
  const y1 = 50 - Math.sin(rad) * 50;
  const x2 = 50 + Math.cos(rad) * 50;
  const y2 = 50 + Math.sin(rad) * 50;
  const def =
    `<linearGradient id="${id}" x1="${x1.toFixed(2)}%" y1="${y1.toFixed(2)}%" x2="${x2.toFixed(2)}%" y2="${y2.toFixed(2)}%">` +
    `<stop offset="0%" stop-color="${toHex(fill.from)}"/>` +
    `<stop offset="100%" stop-color="${toHex(fill.to)}"/>` +
    `</linearGradient>`;
  return { attr: `url(#${id})`, def };
}

/**
 * Resize a screen to exactly fill a destination box.
 *
 * `cover` crops rather than distorts — an app screenshot squashed to fit a
 * device frame is a defect no preflight check would catch, because the
 * geometry is technically correct.
 */
async function fitImage(data: Buffer, width: number, height: number): Promise<string> {
  const out = await sharp(data)
    .resize(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), {
      fit: 'cover',
      position: 'top',
    })
    .png({ compressionLevel: 6 })
    .toBuffer();
  return `data:image/png;base64,${out.toString('base64')}`;
}

function rectSvg(node: RectNode, index: number): { body: string; def: string } {
  const { attr, def } = fillRef(node.fill, `fill-${index}`);
  const opacity = node.opacity !== undefined ? ` opacity="${node.opacity}"` : '';
  const body =
    `<rect x="${node.box.x}" y="${node.box.y}" width="${node.box.width}" height="${node.box.height}" ` +
    `rx="${node.radius}" ry="${node.radius}" fill="${attr}"${opacity}/>`;
  return { body, def };
}

async function imageSvg(node: ImageNode, index: number): Promise<{ body: string; def: string }> {
  const href = await fitImage(node.image.data, node.box.width, node.box.height);
  const clipId = `clip-img-${index}`;
  const def =
    `<clipPath id="${clipId}"><rect x="${node.box.x}" y="${node.box.y}" width="${node.box.width}" ` +
    `height="${node.box.height}" rx="${node.radius}" ry="${node.radius}"/></clipPath>`;
  const body =
    `<image clip-path="url(#${clipId})" x="${node.box.x}" y="${node.box.y}" width="${node.box.width}" ` +
    `height="${node.box.height}" href="${href}" preserveAspectRatio="none"/>`;
  return { body, def };
}

/** A clean synthetic status bar, replacing whatever the capture happened to show. */
function statusBarSvg(x: number, y: number, width: number, height: number, tint: RGB): string {
  const pill = (px: number, pw: number) =>
    `<rect x="${px.toFixed(1)}" y="${(y + height * 0.36).toFixed(1)}" width="${pw.toFixed(1)}" ` +
    `height="${(height * 0.26).toFixed(1)}" rx="${(height * 0.13).toFixed(1)}" fill="${toHex(tint)}" opacity="0.72"/>`;
  const right = x + width;
  return [
    pill(x + width * 0.07, width * 0.11),
    pill(right - width * 0.24, width * 0.07),
    pill(right - width * 0.15, width * 0.05),
    pill(right - width * 0.085, width * 0.055),
  ].join('');
}

async function deviceSvg(node: DeviceNode, index: number): Promise<{ body: string; def: string }> {
  const { box, bezel, radius } = node;
  const screenX = box.x + bezel;
  const screenY = box.y + bezel;
  const screenW = Math.max(1, box.width - bezel * 2);
  const screenH = Math.max(1, box.height - bezel * 2);
  const innerRadius = Math.max(0, radius - bezel);

  const href = await fitImage(node.screen.data, screenW, screenH);
  const clipId = `clip-device-${index}`;
  const shadowId = `shadow-${index}`;

  const defs: string[] = [
    `<clipPath id="${clipId}"><rect x="${screenX}" y="${screenY}" width="${screenW}" height="${screenH}" ` +
      `rx="${innerRadius}" ry="${innerRadius}"/></clipPath>`,
  ];
  if (node.shadow) {
    defs.push(
      `<filter id="${shadowId}" x="-30%" y="-30%" width="160%" height="160%">` +
        `<feDropShadow dx="0" dy="${node.shadow.dy}" stdDeviation="${node.shadow.blur / 2}" ` +
        `flood-color="#000000" flood-opacity="${node.shadow.opacity}"/></filter>`,
    );
  }

  const parts: string[] = [];
  if (bezel > 0) {
    parts.push(
      `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="${radius}" ` +
        `ry="${radius}" fill="${toHex(node.bezelColor)}"${node.shadow ? ` filter="url(#${shadowId})"` : ''}/>`,
    );
  }
  parts.push(
    `<image clip-path="url(#${clipId})" x="${screenX}" y="${screenY}" width="${screenW}" height="${screenH}" ` +
      `href="${href}" preserveAspectRatio="none"/>`,
  );

  if (node.syntheticStatusBar) {
    const barHeight = Math.max(8, screenH * 0.035);
    parts.push(
      `<g clip-path="url(#${clipId})">` +
        `<rect x="${screenX}" y="${screenY}" width="${screenW}" height="${barHeight}" fill="${toHex(
          mix(node.bezelColor, { r: 255, g: 255, b: 255 }, 0.1),
        )}" opacity="0.0"/>` +
        statusBarSvg(screenX, screenY, screenW, barHeight, node.bezelColor) +
        `</g>`,
    );
  }

  const inner = parts.join('');
  if (!node.rotation) return { body: inner, def: defs.join('') };

  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return {
    body: `<g transform="rotate(${node.rotation} ${cx} ${cy})">${inner}</g>`,
    def: defs.join(''),
  };
}

function textSvg(node: TextNode, fonts: FontRegistry): string {
  const font = fonts.resolve(node.font);
  const { fit } = node;
  if (fit.lines.length === 0) return '';

  const tracking = node.letterSpacing ?? 0;
  const lineStep = fit.fontSize * fit.lineHeight;
  const blockHeight = lineStep * fit.lines.length;

  let top = node.box.y;
  if (node.valign === 'middle') top = node.box.y + (node.box.height - blockHeight) / 2;
  else if (node.valign === 'bottom') top = node.box.y + node.box.height - blockHeight;

  const paths: string[] = [];
  fit.lines.forEach((line, i) => {
    const lineWidth = font.advance(line, fit.fontSize, tracking);
    let x = node.box.x;
    if (node.align === 'center') x = node.box.x + (node.box.width - lineWidth) / 2;
    else if (node.align === 'right') x = node.box.x + node.box.width - lineWidth;

    // Baseline: line box top, plus the leading split evenly, plus the ascent.
    const leading = (lineStep - fit.fontSize) / 2;
    const baseline = top + i * lineStep + leading + font.ascender * fit.fontSize;
    paths.push(font.outline(line, x, baseline, fit.fontSize, tracking));
  });

  return `<path d="${paths.join(' ')}" fill="${toHex(node.color)}"/>`;
}

/** Render a Scene to a standalone SVG document. */
export async function sceneToSvg(scene: Scene, fonts: FontRegistry): Promise<string> {
  const ordered: SceneNode[] = [...scene.nodes].sort((a, b) => a.z - b.z);
  const defs: string[] = [];
  const body: string[] = [];

  for (const [index, node] of ordered.entries()) {
    switch (node.kind) {
      case 'rect': {
        const { body: b, def } = rectSvg(node, index);
        if (def) defs.push(def);
        body.push(b);
        break;
      }
      case 'image': {
        const { body: b, def } = await imageSvg(node, index);
        if (def) defs.push(def);
        body.push(b);
        break;
      }
      case 'device': {
        const { body: b, def } = await deviceSvg(node, index);
        if (def) defs.push(def);
        body.push(b);
        break;
      }
      case 'text':
        body.push(textSvg(node, fonts));
        break;
    }
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}">` +
    `<title>${escapeXml(`Frame ${scene.meta.index} — ${scene.meta.narrativeRole}`)}</title>` +
    (defs.length > 0 ? `<defs>${defs.join('')}</defs>` : '') +
    body.join('') +
    `</svg>`
  );
}
