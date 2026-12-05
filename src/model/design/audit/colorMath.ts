import { parseFormatColor, type Rgba } from '../../components/tokens';

// The color math of the contrast check (stage #3587, decision 16): relative luminance and the WCAG 2.x contrast
// ratio on colors parsed with `parseFormatColor`, and the compositing of a translucent color over an opaque one.
// A few pure functions: no dependency, no browser API. `contrast.ts` re-exports them.

/** An opaque color: channels 0 to 255. */
export interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export type { Rgba };

const clamp = (n: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, n));

/** A literal color of the format as channels 0 to 255 and an alpha 0 to 1; `undefined` for anything else. */
export function rgbaOf(text: string): Rgba | undefined {
  const parsed = parseFormatColor(text);
  if (parsed === undefined) return undefined;
  return {
    r: clamp(parsed.r, 0, 255),
    g: clamp(parsed.g, 0, 255),
    b: clamp(parsed.b, 0, 255),
    a: clamp(parsed.a, 0, 1),
  };
}

/** A literal color without its alpha; `undefined` when the text is not a color. */
export function rgbOf(text: string): Rgb | undefined {
  const rgba = rgbaOf(text);
  return rgba === undefined ? undefined : { r: rgba.r, g: rgba.g, b: rgba.b };
}

const byte = (n: number): number => clamp(Math.round(n), 0, 255);

/** `#rrggbb`, lowercase. */
export function hexOf(color: Rgb): string {
  const h = (n: number): string => byte(n).toString(16).padStart(2, '0');
  return `#${h(color.r)}${h(color.g)}${h(color.b)}`;
}

/** The linear value of one sRGB channel (0 to 255), as WCAG 2.x defines it. */
function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** The relative luminance of WCAG 2.x: 0 for black, 1 for white. */
export function relativeLuminance(color: Rgb): number {
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b);
}

/** The WCAG 2.x contrast ratio of two colors, from 1 to 21, not rounded. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The color `top` (with its alpha) painted over the opaque `below`, each channel rounded to a byte. */
export function compositeOver(top: Rgba, below: Rgb): Rgb {
  const mix = (t: number, b: number): number => byte(t * top.a + b * (1 - top.a));
  return { r: mix(top.r, below.r), g: mix(top.g, below.g), b: mix(top.b, below.b) };
}
