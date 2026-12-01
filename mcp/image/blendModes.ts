import type { BlendMode } from '../../src/model/components/componentFormat';

// The W3C Compositing and Blending Level 1 blend functions, in non-premultiplied sRGB like canvas 2D
// (and the app's Konva), for the MCP PNG. Pure: no DOM, so Node and the browser run the same code.
// Channels come in and go out as 0..255 numbers (not rounded); inside, the formulas work in 0..1.

export type Rgb = readonly [number, number, number];
type Rgb01 = [number, number, number];

/** A separable mode: `B(cb, cs)` of one channel in 0..1. */
type Separable = (cb: number, cs: number) => number;

const screen: Separable = (cb, cs) => cb + cs - cb * cs;

const hardLight: Separable = (cb, cs) =>
  cs <= 0.5 ? cb * 2 * cs : screen(cb, 2 * cs - 1);

/** The `D(x)` curve of soft-light. */
function softCurve(x: number): number {
  return x <= 0.25 ? ((16 * x - 12) * x + 4) * x : Math.sqrt(x);
}

const SEPARABLE: Readonly<Record<string, Separable>> = {
  multiply: (cb, cs) => cb * cs,
  screen,
  overlay: (cb, cs) => hardLight(cs, cb),
  darken: Math.min,
  lighten: Math.max,
  'color-dodge': (cb, cs) => {
    if (cb === 0) return 0;
    return cs >= 1 ? 1 : Math.min(1, cb / (1 - cs));
  },
  'color-burn': (cb, cs) => {
    if (cb >= 1) return 1;
    return cs <= 0 ? 0 : 1 - Math.min(1, (1 - cb) / cs);
  },
  'hard-light': hardLight,
  'soft-light': (cb, cs) =>
    cs <= 0.5
      ? cb - (1 - 2 * cs) * cb * (1 - cb)
      : cb + (2 * cs - 1) * (softCurve(cb) - cb),
  difference: (cb, cs) => Math.abs(cb - cs),
  exclusion: (cb, cs) => cb + cs - 2 * cb * cs,
};

// ---------------------------------------------------------------------------
// Non-separable modes: Lum, Sat, ClipColor, SetLum, SetSat.

function lum(c: Rgb01): number {
  return 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
}

function clipColor(c: Rgb01): Rgb01 {
  const l = lum(c);
  const n = Math.min(c[0], c[1], c[2]);
  const x = Math.max(c[0], c[1], c[2]);
  let out: Rgb01 = c;
  if (n < 0) out = out.map((v) => l + ((v - l) * l) / (l - n)) as Rgb01;
  if (x > 1) out = out.map((v) => l + ((v - l) * (1 - l)) / (x - l)) as Rgb01;
  return out;
}

function setLum(c: Rgb01, l: number): Rgb01 {
  const d = l - lum(c);
  return clipColor([c[0] + d, c[1] + d, c[2] + d]);
}

function sat(c: Rgb01): number {
  return Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
}

/** `SetSat`: the smallest channel becomes 0, the largest `s`, the middle one in proportion. */
function setSat(c: Rgb01, s: number): Rgb01 {
  const order = [0, 1, 2].sort((i, j) => c[i]! - c[j]!);
  const [min, mid, max] = order as [number, number, number];
  const out: Rgb01 = [0, 0, 0];
  if (c[max]! > c[min]!) {
    out[mid] = ((c[mid]! - c[min]!) * s) / (c[max]! - c[min]!);
    out[max] = s;
  }
  return out;
}

const NON_SEPARABLE: Readonly<Record<string, (cb: Rgb01, cs: Rgb01) => Rgb01>> = {
  hue: (cb, cs) => setLum(setSat(cs, sat(cb)), lum(cb)),
  saturation: (cb, cs) => setLum(setSat(cb, sat(cs)), lum(cb)),
  color: (cb, cs) => setLum(cs, lum(cb)),
  luminosity: (cb, cs) => setLum(cb, lum(cs)),
};

const to01 = (c: Rgb): Rgb01 => [c[0] / 255, c[1] / 255, c[2] / 255];

/**
 * `B(Cb, Cs)`: the blend function of `mode` for a backdrop color `backdrop` and a source color
 * `source` (0..255 channels, not rounded). `normal` gives the source.
 */
export function blendChannels(mode: BlendMode, backdrop: Rgb, source: Rgb): Rgb01 {
  const separable = SEPARABLE[mode];
  if (separable !== undefined) {
    return [
      separable(backdrop[0] / 255, source[0] / 255) * 255,
      separable(backdrop[1] / 255, source[1] / 255) * 255,
      separable(backdrop[2] / 255, source[2] / 255) * 255,
    ];
  }
  const nonSeparable = NON_SEPARABLE[mode];
  if (nonSeparable === undefined) return [source[0], source[1], source[2]];
  const out = nonSeparable(to01(backdrop), to01(source));
  return [out[0] * 255, out[1] * 255, out[2] * 255];
}

/**
 * The source of alpha `srcAlpha` blended with `mode` over a non-premultiplied backdrop of alpha
 * `backdropAlpha`: `Cs' = (1 − αb)·Cs + αb·B(Cb, Cs)`, then source-over with `Cs'`. A backdrop alpha of 0
 * gives the normal paint, and a source alpha of 0 leaves the backdrop as it is. Channels are 0..255
 * (not rounded) and alphas 0..1.
 */
export function blendOver(
  mode: BlendMode,
  backdrop: Rgb,
  backdropAlpha: number,
  source: Rgb,
  srcAlpha: number,
): { rgb: Rgb01; alpha: number } {
  const alpha = srcAlpha + backdropAlpha * (1 - srcAlpha);
  if (alpha <= 0) return { rgb: [0, 0, 0], alpha: 0 };
  const mixed =
    mode === 'normal' || backdropAlpha <= 0
      ? source
      : blendChannels(mode, backdrop, source);
  const out: Rgb01 = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const cs = (1 - backdropAlpha) * source[c]! + backdropAlpha * mixed[c]!;
    out[c] = (srcAlpha * cs + (1 - srcAlpha) * backdropAlpha * backdrop[c]!) / alpha;
  }
  return { rgb: out, alpha };
}
