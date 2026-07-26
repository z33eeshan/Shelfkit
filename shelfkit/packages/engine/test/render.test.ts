import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { withBriefDefaults } from '../src/brief.js';
import { ingestScreens } from '../src/ingest.js';
import { syntheticScreenSet } from '../src/fixtures.js';
import { defaultRegistry } from '../src/text/font.js';
import { DEVICE_CLASSES } from '../src/spec/play.js';
import { generateDirections } from '../src/direction/generate.js';
import { buildSet } from '../src/pipeline.js';
import { renderScene } from '../src/render/raster.js';
import { sceneToSvg } from '../src/render/svg.js';

const fonts = defaultRegistry();
const brief = withBriefDefaults({
  appName: 'Ledgerly',
  category: 'finance',
  valueProp: 'Know what you owe before it is due',
  audience: 'solo accountants',
  tone: 'precise',
});

async function firstScene() {
  const uploads = (await syntheticScreenSet()).map((data, i) => ({ id: `screen-${i + 1}`, data }));
  const ingested = await ingestScreens(uploads);
  const [direction] = generateDirections({
    brief,
    brandPalette: ingested.palette,
    categoryMap: null,
    stance: 'stand-out',
  });
  const built = await buildSet({
    brief,
    screens: ingested.screens,
    direction: direction!,
    device: DEVICE_CLASSES.phone_portrait,
    fonts,
    maxFrames: 3,
  });
  return built;
}

describe('render output is store-valid', () => {
  it('produces an opaque sRGB PNG at the exact canvas size', async () => {
    const built = await firstScene();
    const raster = await renderScene(built.scenes[0]!, fonts);

    expect(raster.width).toBe(DEVICE_CLASSES.phone_portrait.width);
    expect(raster.height).toBe(DEVICE_CLASSES.phone_portrait.height);
    // Play rejects screenshots with transparency — this is the check that
    // matters more than any other in this file.
    expect(raster.hasAlpha).toBe(false);

    const meta = await sharp(raster.data).metadata();
    expect(meta.format).toBe('png');
    expect(meta.hasAlpha).toBe(false);
  });

  it('produces JPEG without alpha when asked', async () => {
    const built = await firstScene();
    const raster = await renderScene(built.scenes[0]!, fonts, { format: 'jpeg' });
    const meta = await sharp(raster.data).metadata();
    expect(meta.format).toBe('jpeg');
    expect(raster.hasAlpha).toBe(false);
    expect(raster.extension).toBe('jpg');
  });
});

describe('determinism', () => {
  // The Render Guarantee rests on this: the same scene must produce the same
  // bytes, or "preflight passed" says nothing about what the user downloads.
  it('renders identical bytes across repeated runs', async () => {
    const built = await firstScene();
    const a = await renderScene(built.scenes[0]!, fonts);
    const b = await renderScene(built.scenes[0]!, fonts);
    expect(Buffer.compare(a.data, b.data)).toBe(0);
  });

  it('emits no <text> elements — every glyph is an outlined path', async () => {
    const built = await firstScene();
    const svg = await sceneToSvg(built.scenes[0]!, fonts);
    // A <text> element would make the raster depend on the renderer's font
    // resolution, which is exactly the substitution failure we sell against.
    expect(svg).not.toMatch(/<text[\s>]/);
    expect(svg).not.toMatch(/font-family/);
    expect(svg).toMatch(/<path d="/);
  });
});

describe('rendered pixels reflect the composition', () => {
  it('draws copy that is visible against the background', async () => {
    const built = await firstScene();
    const raster = await renderScene(built.scenes[0]!, fonts);
    const { data, info } = await sharp(raster.data).greyscale().raw().toBuffer({ resolveWithObject: true });

    // The caption band should contain both light and dark pixels; a frame that
    // rendered no text at all would be uniform there.
    const caption = built.scenes[0]!.nodes.find((n) => n.kind === 'text')!;
    const y0 = Math.max(0, Math.round(caption.box.y));
    const y1 = Math.min(info.height - 1, Math.round(caption.box.y + caption.box.height));
    let min = 255;
    let max = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = 0; x < info.width; x++) {
        const v = data[y * info.width + x]!;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    expect(max - min).toBeGreaterThan(40);
  });
});
