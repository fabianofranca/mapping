// The readable text color over a background (decision 8 of #5100): the prototype's `inkOn`, pure and without DOM.

const COLOR = /^#([0-9a-fA-F]{6})$/;
/** The relative luminance above which the background is "light" and the ink goes dark. */
const LIGHT_BACKGROUND = 0.18;
const DARK_INK = 0.16;
const LIGHT_INK = 0.9;
const MAX_SATURATION = 0.9;
const STEP = 0.02;
const MIN_CONTRAST = 4.5;
/** What a value that is not a `#RRGGBB` gets: the ink for white. */
const FALLBACK = '#FFFFFF';

type Rgb = readonly [number, number, number];

function parse(color: unknown): Rgb | undefined {
  if (typeof color !== 'string') return undefined;
  const hit = COLOR.exec(color);
  if (hit === null) return undefined;
  const n = parseInt(hit[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Hue in degrees and saturation (HSL) of a color; the hue of a gray is 0. */
function hueAndSaturation([r, g, b]: Rgb): { h: number; s: number } {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z);
  const min = Math.min(x, y, z);
  const d = max - min;
  if (d === 0) return { h: 0, s: 0 };
  const l = (max + min) / 2;
  const s = d / (1 - Math.abs(2 * l - 1));
  const sector =
    max === x ? ((y - z) / d) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return { h: (sector * 60 + 360) % 360, s };
}

function fromHsl(h: number, s: number, l: number): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const sector = Math.floor(h / 60) % 6;
  const [r, g, b] = (
    [
      [c, x, 0],
      [x, c, 0],
      [0, c, x],
      [0, x, c],
      [x, 0, c],
      [c, 0, x],
    ] as const
  )[sector] as readonly [number, number, number];
  return [r, g, b].map((v) => Math.round((v + m) * 255)) as unknown as Rgb;
}

function hex(rgb: Rgb): string {
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/**
 * The text color for a background: its hue, saturation capped at 0.9, lightness 0.16 on a light background
 * (relative luminance above 0.18) or 0.90 on a dark one, stepped by 0.02 away from the background until the
 * contrast reaches 4.5:1. A `#RRGGBB` always gets one; any other input gets the ink for `#FFFFFF`.
 */
export function inkOn(background: unknown): string {
  const rgb = parse(background) ?? parse(FALLBACK)!;
  const back = luminance(rgb);
  const { h, s } = hueAndSaturation(rgb);
  const light = back > LIGHT_BACKGROUND;
  const saturation = Math.min(s, MAX_SATURATION);
  let lightness = light ? DARK_INK : LIGHT_INK;
  for (;;) {
    const ink = fromHsl(h, saturation, lightness);
    const done = contrast(luminance(ink), back) >= MIN_CONTRAST;
    const next = lightness + (light ? -STEP : STEP);
    if (done || next < 0 || next > 1) return hex(ink);
    lightness = Math.round(next * 100) / 100;
  }
}
