/**
 * SVG → store-ready raster.
 *
 * The alpha strip and sRGB conversion here are not housekeeping — Play rejects
 * screenshots carrying transparency, and that rejection is exactly the "I
 * burned a day and it still wouldn't upload" failure this product exists to
 * prevent. Preflight check 13 asserts what this function guarantees.
 */

import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import type { ScreenshotFormat } from '../spec/play.js';
import type { FontRegistry } from '../text/font.js';
import type { Scene } from '../layout/types.js';
import { sceneToSvg } from './svg.js';

export interface RasterOptions {
  format?: ScreenshotFormat;
  /** JPEG quality, 1-100. Ignored for PNG. */
  quality?: number;
}

export interface RasterResult {
  data: Buffer;
  format: ScreenshotFormat;
  width: number;
  height: number;
  hasAlpha: boolean;
  colorProfile: 'srgb';
  /** Convenience for export naming. */
  extension: 'png' | 'jpg';
}

export async function rasterizeSvg(
  svg: string,
  width: number,
  options: RasterOptions = {},
): Promise<RasterResult> {
  const format = options.format ?? 'png24';

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    // No font loading is configured because no <text> element is ever emitted —
    // every glyph arrives as a path. If this ever needed a font directory, the
    // renderer would have stopped being deterministic.
    background: 'rgba(0,0,0,0)',
  });
  const png = resvg.render().asPng();

  const pipeline = sharp(png)
    // Compositing onto opaque white first means a stray transparent pixel
    // becomes white rather than black, which is what flattening would do.
    .flatten({ background: '#ffffff' })
    .toColorspace('srgb');

  const data =
    format === 'jpeg'
      ? await pipeline.jpeg({ quality: options.quality ?? 92, chromaSubsampling: '4:4:4' }).toBuffer()
      : await pipeline.png({ compressionLevel: 9, palette: false }).toBuffer();

  const meta = await sharp(data).metadata();
  return {
    data,
    format,
    width: meta.width ?? width,
    height: meta.height ?? 0,
    hasAlpha: meta.hasAlpha ?? false,
    colorProfile: 'srgb',
    extension: format === 'jpeg' ? 'jpg' : 'png',
  };
}

export async function renderScene(
  scene: Scene,
  fonts: FontRegistry,
  options: RasterOptions = {},
): Promise<RasterResult> {
  const svg = await sceneToSvg(scene, fonts);
  return rasterizeSvg(svg, scene.width, options);
}

/** Render a set, sequentially — parallel sharp pipelines fight over the pool. */
export async function renderScenes(
  scenes: Scene[],
  fonts: FontRegistry,
  options: RasterOptions = {},
): Promise<RasterResult[]> {
  const out: RasterResult[] = [];
  for (const scene of scenes) {
    out.push(await renderScene(scene, fonts, options));
  }
  return out;
}
