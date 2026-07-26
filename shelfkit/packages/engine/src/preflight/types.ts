/** Preflight vocabulary. Fourteen checks, three outcomes, one visible verdict. */

import type { DeviceClass, ScreenshotFormat } from '../spec/play.js';
import type { FontRegistry } from '../text/font.js';
import type { Scene } from '../layout/types.js';

export type CheckStatus = 'pass' | 'warn' | 'fail';

export type CheckGroup = 'layout' | 'typography' | 'color' | 'store-spec';

export interface CheckResult {
  /** 1-14, stable. Users cite these numbers in support threads. */
  number: number;
  id: string;
  group: CheckGroup;
  title: string;
  status: CheckStatus;
  /** What was measured, in the user's terms — never a stack trace. */
  detail: string;
  /** Which frame this applies to; null for set-level checks. */
  frameIndex: number | null;
  /**
   * Present on a fail the engine cannot fix itself. This is the specific
   * instruction the export blocker shows.
   */
  fixInstruction?: string;
}

export interface ExportTarget {
  format: ScreenshotFormat;
  /** Play rejects screenshots carrying an alpha channel. */
  hasAlpha: boolean;
  colorProfile: 'srgb' | string;
}

export interface CheckContext {
  scenes: Scene[];
  device: DeviceClass;
  fonts: FontRegistry;
  target: ExportTarget;
}

export interface Check {
  number: number;
  id: string;
  group: CheckGroup;
  title: string;
  /** Set-level checks run once over all frames; frame-level run per frame. */
  scope: 'frame' | 'set';
  run(context: CheckContext, scene: Scene | null): CheckResult[];
}

export interface Resolution {
  frameIndex: number | null;
  checkNumber: number;
  /** Reported to the user verbatim — "Frame 4 caption reduced from 3 lines to 2". */
  message: string;
}

export interface PreflightReport {
  checks: CheckResult[];
  resolutions: Resolution[];
  passed: number;
  warned: number;
  failed: number;
  total: number;
  /** True when nothing blocks export. Warnings do not block. */
  exportable: boolean;
  /** The line shown above the download button. */
  headline: string;
}
