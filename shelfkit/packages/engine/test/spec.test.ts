import { describe, expect, it } from 'vitest';
import { GRID } from '../src/tokens.js';
import {
  DEVICE_CLASSES,
  SCREENSHOT_RULES,
  safeArea,
  validateFrameCount,
  validateScreenshotDimensions,
} from '../src/spec/play.js';

describe('Play screenshot rules', () => {
  it('accepts the recommended sizes for every device class we ship', () => {
    for (const device of Object.values(DEVICE_CLASSES)) {
      const verdict = validateScreenshotDimensions(device.width, device.height);
      expect(verdict.failures, `${device.id} should be valid`).toEqual([]);
      expect(verdict.valid).toBe(true);
    }
  });

  it('rejects a shortest edge below 320px', () => {
    expect(validateScreenshotDimensions(300, 600).valid).toBe(false);
  });

  it('rejects a longest edge above 3840px', () => {
    expect(validateScreenshotDimensions(2000, 4000).valid).toBe(false);
  });

  it('rejects a long edge more than twice the short edge', () => {
    // 1:2.5 — inside the absolute pixel bounds but outside Play's ratio rule.
    const verdict = validateScreenshotDimensions(1000, 2500);
    expect(verdict.valid).toBe(false);
    expect(verdict.failures.join(' ')).toMatch(/exceeds 2x|outside Play/);
  });

  it('rejects aspect ratios outside 1:2 to 2:1', () => {
    expect(validateScreenshotDimensions(400, 1000).valid).toBe(false);
    expect(validateScreenshotDimensions(1000, 400).valid).toBe(false);
  });
});

describe('frame counts', () => {
  it('blocks below the publish minimum', () => {
    expect(validateFrameCount(1).publishable).toBe(false);
  });

  it('publishes at 2 but flags that 4 is needed for recommendation surfaces', () => {
    const verdict = validateFrameCount(2);
    expect(verdict.publishable).toBe(true);
    expect(verdict.recommended).toBe(false);
  });

  it('is fully valid at the recommended count', () => {
    const verdict = validateFrameCount(SCREENSHOT_RULES.recommendedCount);
    expect(verdict.publishable && verdict.recommended && !verdict.overLimit).toBe(true);
  });

  it('flags more than 8 per form factor', () => {
    expect(validateFrameCount(9).overLimit).toBe(true);
  });
});

describe('safe area', () => {
  // Regression: an off-grid safe area made the safe-area check and the grid
  // check each undo the other's fix, and preflight never converged.
  it('is grid-aligned on every device class', () => {
    for (const device of Object.values(DEVICE_CLASSES)) {
      const safe = safeArea(device);
      for (const [key, value] of Object.entries(safe)) {
        expect(value % GRID, `${device.id}.${key} = ${value} is off the ${GRID}px grid`).toBe(0);
      }
    }
  });

  it('sits inside the canvas', () => {
    for (const device of Object.values(DEVICE_CLASSES)) {
      const safe = safeArea(device);
      expect(safe.x).toBeGreaterThan(0);
      expect(safe.x + safe.width).toBeLessThanOrEqual(device.width);
      expect(safe.y + safe.height).toBeLessThanOrEqual(device.height);
    }
  });
});
