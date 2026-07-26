/** sRGB color parsing, contrast math and manipulation. No dependencies. */

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface HSL {
  h: number;
  s: number;
  l: number;
}

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function parseHex(input: string): RGB {
  const m = HEX_RE.exec(input.trim());
  if (!m) throw new Error(`Not a hex color: ${input}`);
  let hex = m[1]!;
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

export function isHex(input: string): boolean {
  return HEX_RE.test(input.trim());
}

export function toHex({ r, g, b }: RGB): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** WCAG relative luminance. */
export function luminance(color: RGB): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** WCAG contrast ratio, always >= 1. */
export function contrastRatio(a: RGB, b: RGB): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export function rgbToHsl({ r, g, b }: RGB): HSL {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return { h: h * 360, s, l };
}

export function hslToRgb({ h, s, l }: HSL): RGB {
  const hn = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return {
    r: Math.round(hue(hn + 1 / 3) * 255),
    g: Math.round(hue(hn) * 255),
    b: Math.round(hue(hn - 1 / 3) * 255),
  };
}

export function lighten(color: RGB, amount: number): RGB {
  const hsl = rgbToHsl(color);
  return hslToRgb({ ...hsl, l: Math.min(1, hsl.l + amount) });
}

export function darken(color: RGB, amount: number): RGB {
  const hsl = rgbToHsl(color);
  return hslToRgb({ ...hsl, l: Math.max(0, hsl.l - amount) });
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

/** True when a background reads as dark, so callers can pick a light-on-dark pair. */
export function isDark(color: RGB): boolean {
  return luminance(color) < 0.4;
}

export const WHITE: RGB = { r: 255, g: 255, b: 255 };
export const BLACK: RGB = { r: 0, g: 0, b: 0 };

/**
 * Return a foreground close to `preferred` that clears `target` contrast
 * against `background`, walking lightness toward whichever pole is reachable.
 *
 * This is the auto-resolution behind preflight check 9: we do not ship
 * low-contrast copy, and we do not silently swap the designer's color for pure
 * white either — we move it the minimum distance that satisfies the rule.
 */
export function ensureContrast(preferred: RGB, background: RGB, target: number): RGB {
  if (contrastRatio(preferred, background) >= target) return preferred;

  const hsl = rgbToHsl(preferred);
  let best = preferred;
  let bestRatio = contrastRatio(preferred, background);

  const walk = (towardLight: boolean): RGB | null => {
    for (let step = 1; step <= 100; step++) {
      const delta = step / 100;
      const l = towardLight ? Math.min(1, hsl.l + delta) : Math.max(0, hsl.l - delta);
      const candidate = hslToRgb({ ...hsl, l });
      const ratio = contrastRatio(candidate, background);
      if (ratio > bestRatio) {
        bestRatio = ratio;
        best = candidate;
      }
      if (ratio >= target) return candidate;
    }
    return null;
  };

  // Try the direction the background suggests, then the other one. Committing
  // to a single direction fails against mid-tone grounds — a brand blue at 60%
  // lightness cannot reach AA by going lighter, only by going darker, and a
  // one-way walk would give up and ship the near-miss.
  const preferLight = isDark(background);
  return (
    walk(preferLight) ??
    walk(!preferLight) ??
    // Desaturating buys headroom neither lightness walk could.
    (() => {
      for (const pole of preferLight ? [1, 0] : [0, 1]) {
        for (let step = 0; step <= 100; step++) {
          const candidate = hslToRgb({ h: hsl.h, s: Math.max(0, hsl.s * (1 - step / 100)), l: pole });
          const ratio = contrastRatio(candidate, background);
          if (ratio >= target) return candidate;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            best = candidate;
          }
        }
      }
      return best;
    })()
  );
}

/** Pick whichever of black/white contrasts hardest against a background. */
export function bestNeutralOn(background: RGB): RGB {
  return contrastRatio(WHITE, background) >= contrastRatio(BLACK, background) ? WHITE : BLACK;
}
