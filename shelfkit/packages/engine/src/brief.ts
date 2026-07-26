/** The Smart Brief (F1) and the project shape everything else is built from. */

export type Tone = 'confident' | 'friendly' | 'precise' | 'playful' | 'premium';

export const TONES: Tone[] = ['confident', 'friendly', 'precise', 'playful', 'premium'];

export interface Brief {
  appName: string;
  /** Play category slug or free text. Drives defaults, never blocks. */
  category: string;
  /** The single most important input — this becomes frame 1. */
  valueProp: string;
  /** Free text, e.g. "busy parents", "solo accountants". */
  audience: string;
  tone: Tone;
  /** Advanced, optional. Falls back to the palette extracted from the screens. */
  brandColor?: string;
  fontPreference?: 'sans' | 'serif';
  locale?: string;
  /** Features worth a frame each, in the user's own words. Optional. */
  features?: string[];
  /**
   * A rating, review line or trust claim the user can actually substantiate.
   * Required for the social-proof frame-1 variant — we will not invent one.
   */
  socialProof?: string;
}

/** Everything a brief does not have to state, so Generate is reachable in 30s. */
export function withBriefDefaults(partial: Partial<Brief> & { appName: string }): Brief {
  return {
    category: 'productivity',
    valueProp: '',
    audience: 'people who want this done faster',
    tone: 'confident',
    locale: 'en',
    ...partial,
  };
}

/** A classified app screen (F2). */
export type ScreenKind = 'onboarding' | 'list' | 'detail' | 'empty' | 'settings' | 'unknown';

export interface AppScreen {
  id: string;
  data: Buffer;
  width: number;
  height: number;
  kind: ScreenKind;
  /** Set when the upload is below the resolution we can render well from. */
  lowResolution: boolean;
  /** Detected status bar height in px, if one was found. */
  statusBarHeight: number | null;
}
