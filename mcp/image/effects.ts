import type { BlendMode } from '../../src/model/components/componentFormat';
import type { Point } from '../../src/model/components/scene';
import { blendOver } from './blendModes';
import type { PixelRect, Raster } from './raster';

// Rasterizer effects: stroke dashing and the blurred shadow mask.

export interface Path2 {
  readonly points: Point[];
  readonly closed: boolean;
}

interface Walk {
  index: number;
  left: number;
  on: boolean;
  current: Point[];
  readonly out: Path2[];
}

/** Reaches a pattern boundary at `p`: closes the on segment, or opens a new one, and toggles state. */
function advance(walk: Walk, cycle: readonly number[], p: Point): void {
  if (walk.on) {
    walk.current.push(p);
    walk.out.push({ points: walk.current, closed: false });
    walk.current = [];
  } else {
    walk.current = [p];
  }
  walk.on = !walk.on;
  walk.index = (walk.index + 1) % cycle.length;
  walk.left = cycle[walk.index]!;
}

/** Dashing of a polyline (open; the closing already comes as a repeated last point). */
function dashLine(points: readonly Point[], cycle: readonly number[]): Path2[] {
  const walk: Walk = {
    index: 0,
    left: cycle[0]!,
    on: true,
    current: [points[0]!],
    out: [],
  };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    let done = 0;
    while (length - done > walk.left) {
      done += walk.left;
      const t = done / length;
      advance(walk, cycle, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    walk.left -= length - done;
    if (walk.on) walk.current.push(b);
  }
  if (walk.on && walk.current.length > 1) {
    walk.out.push({ points: walk.current, closed: false });
  }
  return walk.out;
}

/** Cuts the polylines into the "on" segments of the `dash` pattern (on, gap, on, gap…), in local units. */
export function dashPaths(subpaths: readonly Path2[], dash: readonly number[]): Path2[] {
  const pattern = dash.map((d) => Math.max(0, d));
  if (!pattern.some((d) => d > 0)) return [...subpaths];
  const cycle = pattern.length % 2 === 1 ? [...pattern, ...pattern] : pattern;
  return subpaths.flatMap((sub) =>
    dashLine(sub.closed ? [...sub.points, sub.points[0]!] : sub.points, cycle),
  );
}

/** Blur by three box passes (approximates the Gaussian), on the `alpha` channel (0..1). */
export function blurAlpha(
  alpha: Float32Array,
  width: number,
  height: number,
  sigma: number,
): void {
  const radius = Math.max(0, Math.round(sigma * 1.2));
  if (radius === 0) return;
  const tmp = new Float32Array(alpha.length);
  for (let pass = 0; pass < 3; pass++) {
    boxPass(alpha, tmp, width, height, radius, true);
    boxPass(tmp, alpha, width, height, radius, false);
  }
}

function boxPass(
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  radius: number,
  horizontal: boolean,
  clamp = false,
): void {
  const lines = horizontal ? height : width;
  const length = horizontal ? width : height;
  const at = (line: number, i: number) =>
    horizontal ? line * width + i : i * width + line;
  // Outside the line: zero, or (clamp) the nearest edge sample.
  const sample = (line: number, i: number): number => {
    if (i >= 0 && i < length) return src[at(line, i)]!;
    return clamp ? src[at(line, i < 0 ? 0 : length - 1)]! : 0;
  };
  const size = 2 * radius + 1;
  for (let line = 0; line < lines; line++) {
    let sum = 0;
    for (let i = -radius; i <= radius; i++) sum += sample(line, i);
    for (let i = 0; i < length; i++) {
      dst[at(line, i)] = sum / size;
      sum += sample(line, i + radius + 1) - sample(line, i - radius);
    }
  }
}

/**
 * The box radius for `sigma` (three boxes of radius r have variance r(r + 1): the r closest to `sigma`),
 * clamped to `max`: with the edge pixels repeated, a larger radius gives the same result.
 */
export function boxRadiusFor(sigma: number, max: number): number {
  const radius = Math.round((Math.sqrt(1 + 4 * sigma * sigma) - 1) / 2);
  return Math.min(radius, Math.max(0, Math.floor(max)));
}

/**
 * Gaussian blur (`sigma` is the standard deviation, in pixels, like CSS `blur()`) of an RGBA region,
 * in place, by three box passes with the edge pixels repeated. The channels are blurred premultiplied
 * by alpha, so a transparent pixel does not bleed its color.
 */
export function blurRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  sigma: number,
): void {
  const radius = boxRadiusFor(sigma, Math.max(width, height));
  if (radius <= 0 || width === 0 || height === 0) return;
  const planes = premultipliedPlanes(data, width * height);
  const tmp = new Float32Array(width * height);
  for (const plane of planes) {
    for (let pass = 0; pass < 3; pass++) {
      boxPass(plane, tmp, width, height, radius, true, true);
      boxPass(tmp, plane, width, height, radius, false, true);
    }
  }
  writePlanes(data, planes);
}

/** The R, G, B (premultiplied by alpha) and A planes of an RGBA buffer, in 0..255 and 0..1. */
function premultipliedPlanes(data: Uint8ClampedArray, count: number): Float32Array[] {
  const planes = [0, 1, 2, 3].map(() => new Float32Array(count));
  for (let i = 0; i < count; i++) {
    const a = data[i * 4 + 3]! / 255;
    for (let c = 0; c < 3; c++) planes[c]![i] = data[i * 4 + c]! * a;
    planes[3]![i] = a;
  }
  return planes;
}

/** Writes the `premultipliedPlanes` back into `data`, un-premultiplied. */
function writePlanes(data: Uint8ClampedArray, planes: Float32Array[]): void {
  const alpha = planes[3]!;
  for (let i = 0; i < alpha.length; i++) {
    const a = alpha[i]!;
    for (let c = 0; c < 3; c++) data[i * 4 + c] = a > 0 ? planes[c]![i]! / a : 0;
    data[i * 4 + 3] = a * 255;
  }
}

/** Maximum size (pixels) of a shadow's temporary mask. */
export const MAX_SHADOW_PIXELS = 4096 * 4096;

/**
 * Paints the shadow: `mask` is the coverage (0..1) of the outline in `box` (raster pixels); it is
 * blurred (`sigma`), shifted by `offset` (`dx`, `dy`) and blended in `color` over `raster`, within `clip`
 * (with `mode`, a node's `blendMode`: `normal` is the plain paint).
 */
export function compositeShadow(
  raster: Raster,
  mask: Float32Array,
  box: PixelRect,
  sigma: number,
  offset: { dx: number; dy: number },
  color: { rgb: readonly [number, number, number]; alpha: number },
  clip: PixelRect,
  mode: BlendMode = 'normal',
): void {
  blurAlpha(mask, box.width, box.height, sigma);
  const x0 = Math.max(0, Math.floor(clip.x));
  const y0 = Math.max(0, Math.floor(clip.y));
  const x1 = Math.min(raster.width, Math.ceil(clip.x + clip.width));
  const y1 = Math.min(raster.height, Math.ceil(clip.y + clip.height));
  const ox = Math.round(box.x + offset.dx);
  const oy = Math.round(box.y + offset.dy);
  for (let y = Math.max(y0, oy); y < Math.min(y1, oy + box.height); y++) {
    for (let x = Math.max(x0, ox); x < Math.min(x1, ox + box.width); x++) {
      const a = mask[(y - oy) * box.width + (x - ox)]! * color.alpha;
      if (a <= 0.002) continue;
      const i = (y * raster.width + x) * 4;
      const dstA = raster.data[i + 3]! / 255;
      if (mode !== 'normal' && dstA > 0) {
        const { data } = raster;
        const out = blendOver(
          mode,
          [data[i]!, data[i + 1]!, data[i + 2]!],
          dstA,
          color.rgb,
          Math.min(1, a),
        );
        data.set([out.rgb[0], out.rgb[1], out.rgb[2], out.alpha * 255], i);
        continue;
      }
      const outA = a + dstA * (1 - a);
      for (let c = 0; c < 3; c++) {
        raster.data[i + c] =
          (color.rgb[c]! * a + raster.data[i + c]! * dstA * (1 - a)) / outA;
      }
      raster.data[i + 3] = outA * 255;
    }
  }
}

/**
 * Paints an inner shadow (CSS `inset`): `hole` is the coverage (0..1) of the shape shrunk by
 * `spread` and already shifted by the offset, `inside` the coverage of the shape itself, both in
 * `box`. The inverted `hole` is blurred (`sigma`) and multiplied by `inside`, and the result is
 * blended in `color` over `raster`, within `clip` (with `mode`, as `compositeShadow`).
 */
export function compositeInnerShadow(
  raster: Raster,
  masks: { hole: Float32Array; inside: Float32Array },
  box: PixelRect,
  sigma: number,
  color: { rgb: readonly [number, number, number]; alpha: number },
  clip: PixelRect,
  mode: BlendMode = 'normal',
): void {
  const { hole, inside } = masks;
  const mask = new Float32Array(hole.length);
  for (let i = 0; i < mask.length; i++) mask[i] = 1 - hole[i]!;
  blurAlpha(mask, box.width, box.height, sigma);
  for (let i = 0; i < mask.length; i++) mask[i] = mask[i]! * inside[i]!;
  compositeShadow(raster, mask, box, 0, { dx: 0, dy: 0 }, color, clip, mode);
}
