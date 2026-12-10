import type { TextMeasurer } from '../../src/model/components/instantiate';
import type { BlendMode, ScreenAnchor } from '../../src/model/components/componentFormat';
import { CUT_REACH, cutsText } from '../../src/model/components/textWrap';
import { gapOutlines } from '../../src/model/components/strokeGaps';
import { parseFormatColor } from '../../src/model/components/tokens';
import {
  sideStrokes,
  spreadRadius,
  strokeAlignInset,
  strokeRadius,
} from '../../src/model/components/strokeSides';
import {
  multiply,
  nodeMatrix,
  translate,
  type CornerRadius,
  type Matrix,
  type Paint,
  type Point,
  type FrameNode,
  type ClipPath,
  type GroupNode,
  type SceneNode,
  type SceneTextRun,
  type Shadow,
  type TextNode,
} from '../../src/model/components/scene';
import {
  MAX_SHADOW_PIXELS,
  blurRgba,
  compositeInnerShadow,
  compositeShadow,
  dashPaths,
} from './effects';
import { blendOver } from './blendModes';
import { gradientShader, type Shader } from './gradientShader';
import { imageShader } from './imageShader';
import type { PackageImages } from './packageImages';
import { clampRect, createRaster, crop, type PixelRect, type Raster } from './raster';
import { avatarPlacements, iconPlacements, textBars, type TextBar } from './textBars';
import { avatarInk, iconInk, textInk } from './textLayout';
import type { PersonPhotos } from './personPhotos';
import type { FontBook } from './textMeasurer';

export { textBars, type TextBar };

// Simplified drawing of a component scene, in pixels, for `get_marking_image` on a blank
// screen. The server has no fonts or canvas: shapes become polygons filled by
// scanline with (smoothed) coverage, the gradient is painted per pixel (a shader), the image becomes
// a gray placeholder (a package image, with `view.images`, is sampled into the shape). With `view.fonts` the text is drawn with the font's glyphs (wrapping, `…`
// and runs); without it, it becomes bars (one per line, in the text color). Stroke with `align`, dashes,
// `cap`/`join` and `sides`, and blurred shadow. Pure: no disk.

/** Drawing window: scale from the image to the raster and the region (in raster pixels) to paint. */
export interface SceneView {
  readonly scaleX: number;
  readonly scaleY: number;
  readonly clip: PixelRect;
  /** Fonts for drawing the text; absent = the text becomes bars (the simplified drawing). */
  readonly fonts?: FontBook;
  /**
   * The decoded package images (an `image` paint's `asset`); absent, or an image it does not hold =
   * the placeholder. The drawing's `specId` says which package an `asset` belongs to.
   */
  readonly images?: PackageImages;
  /** The decoded photos of the people a mention chip cites; absent, or a photo it does not hold = the initials. */
  readonly photos?: PersonPhotos;
  /** Where the image's origin (0, 0) sits in the raster, in raster pixels (default 0, 0). */
  readonly originX?: number;
  readonly originY?: number;
}

type Rgb = readonly [number, number, number];

interface Color {
  readonly rgb: Rgb;
  readonly alpha: number;
}

type Polygon = readonly Point[];

interface Subpath {
  readonly points: Point[];
  readonly closed: boolean;
}

/** Color of the image placeholder (without the file's data on the server). */
const IMAGE_PLACEHOLDER: Color = { rgb: [158, 158, 158], alpha: 0.5 };
/** Vertical subsamples per pixel in the coverage. */
const SUBSAMPLES = 4;
const CURVE_STEPS = 16;
const CORNER_STEPS = 10;
const ELLIPSE_STEPS = 64;
const CIRCLE_STEPS = 12;

// ---------------------------------------------------------------------------
// Cores

/**
 * The color the model's reader (`parseFormatColor`) understands, `transparent` as alpha 0, with the
 * channels clamped; anything else (including a named color such as `red`) becomes `null`.
 */
export function parseColor(text: string): Color | null {
  if (text.trim().toLowerCase() === 'transparent') return { rgb: [0, 0, 0], alpha: 0 };
  const color = parseFormatColor(text);
  if (color === undefined) return null;
  return {
    rgb: [clamp255(color.r), clamp255(color.g), clamp255(color.b)],
    alpha: Math.min(1, Math.max(0, color.a)),
  };
}

function clamp255(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

/**
 * The solid color a paint becomes where only one color fits (a stroke, the text): the gradient's
 * first stop, or the placeholder of an image. A fill uses `fillSource`, which paints the gradients.
 */
function paintColor(paint: Paint): Color | null {
  let base: Color | null;
  switch (paint.type) {
    case 'solid':
      base = parseColor(paint.color);
      break;
    case 'linear':
    case 'radial':
    case 'angular':
      base = paint.stops[0] ? parseColor(paint.stops[0].color) : null;
      break;
    case 'image':
      base = IMAGE_PLACEHOLDER;
      break;
  }
  if (base === null) return null;
  return { rgb: base.rgb, alpha: base.alpha * (paint.opacity ?? 1) };
}

/**
 * What a fill paints with: the color of a solid or image paint (the caller applies the node's
 * opacity), or the shader of a gradient, which takes the node's `matrix` (local → raster) and the
 * accumulated `opacity` itself. `null` when the paint draws nothing.
 */
function fillSource(
  paint: Paint,
  matrix: Matrix,
  opacity: number,
): Color | Shader | null {
  if (paint.type === 'image' || paint.type === 'solid') return paintColor(paint);
  return gradientShader(paint, matrix, opacity, parseColor);
}

// ---------------------------------------------------------------------------
// Geometria

function apply(m: Matrix, p: Point): Point {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

function signedArea(poly: Polygon): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** Positive orientation, so the pieces of a stroke add up in the non-zero fill. */
function oriented(poly: Polygon): Polygon {
  return signedArea(poly) < 0 ? [...poly].reverse() : poly;
}

const hasRadius = (radius: CornerRadius): boolean =>
  typeof radius === 'number' ? radius > 0 : radius.some((r) => r > 0);

function radii(cornerRadius: CornerRadius, width: number, height: number): number[] {
  const list =
    typeof cornerRadius === 'number'
      ? [cornerRadius, cornerRadius, cornerRadius, cornerRadius]
      : [...cornerRadius];
  const limit = Math.max(0, Math.min(width, height) / 2);
  return list.map((r) => Math.min(Math.max(0, r), limit));
}

/** Rectangle (with rounded corners) as a polygon in local space. */
function roundedRect(width: number, height: number, cornerRadius: CornerRadius): Point[] {
  const [tl, tr, br, bl] = radii(cornerRadius, width, height) as [
    number,
    number,
    number,
    number,
  ];
  if (tl + tr + br + bl === 0) {
    return [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ];
  }
  const points: Point[] = [];
  const corner = (cx: number, cy: number, r: number, from: number) => {
    if (r === 0) {
      points.push({ x: cx, y: cy });
      return;
    }
    for (let i = 0; i <= CORNER_STEPS; i++) {
      const angle = from + (Math.PI / 2) * (i / CORNER_STEPS);
      points.push({ x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) });
    }
  };
  corner(tl, tl, tl, Math.PI);
  corner(width - tr, tr, tr, Math.PI * 1.5);
  corner(width - br, height - br, br, 0);
  corner(bl, height - bl, bl, Math.PI / 2);
  return points;
}

function ellipse(width: number, height: number): Point[] {
  const rx = width / 2;
  const ry = height / 2;
  return Array.from({ length: ELLIPSE_STEPS }, (_, i) => {
    const angle = (Math.PI * 2 * i) / ELLIPSE_STEPS;
    return { x: rx + rx * Math.cos(angle), y: ry + ry * Math.sin(angle) };
  });
}

// ---------------------------------------------------------------------------
// Caminhos SVG

const NUMBER = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/y;

/** Reads an SVG number at `at`; returns it and the next position, or `null` if there is no number. */
function readNumber(d: string, at: number): [number, number] | null {
  NUMBER.lastIndex = at;
  const found = NUMBER.exec(d);
  return found ? [Number(found[0]), NUMBER.lastIndex] : null;
}

/** Arguments 4 and 5 (indices 3 and 4) of `A` are single-digit flags, with no mandatory separator. */
function isArcFlag(command: string, argIndex: number): boolean {
  return command.toUpperCase() === 'A' && (argIndex % 7 === 3 || argIndex % 7 === 4);
}

function tokenize(d: string): (string | number)[] {
  const tokens: (string | number)[] = [];
  let i = 0;
  let command = '';
  let argIndex = 0;
  while (i < d.length) {
    const ch = d[i]!;
    if (/[A-Za-z]/.test(ch)) {
      tokens.push(ch);
      command = ch;
      argIndex = 0;
      i++;
    } else if (isArcFlag(command, argIndex) && (ch === '0' || ch === '1')) {
      tokens.push(Number(ch));
      argIndex++;
      i++;
    } else {
      const found = readNumber(d, i);
      if (found) {
        tokens.push(found[0]);
        argIndex++;
        i = found[1];
      } else {
        i++;
      }
    }
  }
  return tokens;
}

const ARITY: Readonly<Record<string, number>> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
  Z: 0,
};

/**
 * Parses the SVG `d` into subpaths of points: curves into segments and arcs as a straight line to the
 * end point. An invalid or truncated command ends the reading with what was already read.
 */
export function flattenPath(d: string): Subpath[] {
  const tokens = tokenize(d);
  const subpaths: Subpath[] = [];
  let current: Point[] = [];
  let closed = false;
  let pos: Point = { x: 0, y: 0 };
  let start: Point = pos;
  let lastCubic: Point | null = null;
  let lastQuad: Point | null = null;

  const flush = () => {
    if (current.length > 1 || (current.length === 1 && closed)) {
      subpaths.push({ points: current, closed });
    }
    current = [];
    closed = false;
  };
  const lineTo = (p: Point) => {
    if (current.length === 0) current.push(pos);
    current.push(p);
    pos = p;
  };

  let i = 0;
  let command = '';
  while (i < tokens.length) {
    const token = tokens[i]!;
    if (typeof token === 'string') {
      command = token;
      i++;
      if (!(command.toUpperCase() in ARITY)) break;
      if (command === 'Z' || command === 'z') {
        if (current.length > 0) {
          closed = true;
          pos = start;
          flush();
        }
        lastCubic = null;
        lastQuad = null;
        // A loose number after Z has no command: it ends the path.
        command = '';
        continue;
      }
    } else if (command === '') {
      break;
    }
    const upper = command.toUpperCase();
    const arity = ARITY[upper]!;
    const args = tokens.slice(i, i + arity);
    if (args.length < arity || args.some((a) => typeof a !== 'number')) break;
    i += arity;
    const n = args as number[];
    const relative = command !== upper;
    const ox = relative ? pos.x : 0;
    const oy = relative ? pos.y : 0;
    let cubic: Point | null = null;
    let quad: Point | null = null;
    switch (upper) {
      case 'M': {
        flush();
        pos = { x: ox + n[0]!, y: oy + n[1]! };
        start = pos;
        current = [pos];
        // Following pairs of an M are L.
        command = relative ? 'l' : 'L';
        break;
      }
      case 'L':
        lineTo({ x: ox + n[0]!, y: oy + n[1]! });
        break;
      case 'H':
        lineTo({ x: relative ? pos.x + n[0]! : n[0]!, y: pos.y });
        break;
      case 'V':
        lineTo({ x: pos.x, y: relative ? pos.y + n[0]! : n[0]! });
        break;
      case 'C': {
        const c1 = { x: ox + n[0]!, y: oy + n[1]! };
        const c2 = { x: ox + n[2]!, y: oy + n[3]! };
        const end = { x: ox + n[4]!, y: oy + n[5]! };
        cubicTo(lineTo, pos, c1, c2, end);
        cubic = c2;
        break;
      }
      case 'S': {
        const c1: Point = lastCubic
          ? { x: 2 * pos.x - lastCubic.x, y: 2 * pos.y - lastCubic.y }
          : pos;
        const c2 = { x: ox + n[0]!, y: oy + n[1]! };
        const end = { x: ox + n[2]!, y: oy + n[3]! };
        cubicTo(lineTo, pos, c1, c2, end);
        cubic = c2;
        break;
      }
      case 'Q': {
        const c = { x: ox + n[0]!, y: oy + n[1]! };
        const end = { x: ox + n[2]!, y: oy + n[3]! };
        quadTo(lineTo, pos, c, end);
        quad = c;
        break;
      }
      case 'T': {
        const c: Point = lastQuad
          ? { x: 2 * pos.x - lastQuad.x, y: 2 * pos.y - lastQuad.y }
          : pos;
        const end = { x: ox + n[0]!, y: oy + n[1]! };
        quadTo(lineTo, pos, c, end);
        quad = c;
        break;
      }
      case 'A':
        arcTo(lineTo, pos, n, { x: ox + n[5]!, y: oy + n[6]! });
        break;
    }
    lastCubic = cubic;
    lastQuad = quad;
  }
  flush();
  return subpaths;
}

type LineTo = (p: Point) => void;

function cubicTo(lineTo: LineTo, p0: Point, c1: Point, c2: Point, p1: Point): void {
  for (let s = 1; s <= CURVE_STEPS; s++) {
    const t = s / CURVE_STEPS;
    const u = 1 - t;
    lineTo({
      x:
        u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x,
      y:
        u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y,
    });
  }
}

/** Steps per quarter turn when flattening an arc. */
const ARC_STEPS_PER_QUARTER = 8;

interface ArcCenter {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly phi: number;
  readonly theta1: number;
  readonly delta: number;
}

/** Oriented angle from vector (ux, uy) to (vx, vy). */
const vectorAngle = (ux: number, uy: number, vx: number, vy: number): number =>
  Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);

/**
 * Extreme points of the SVG elliptical arc (`A rx ry rot large sweep x y`) as center and angles
 * (SVG 1.1, F.6.5). A radius that is too small grows until it fits both points.
 */
function arcCenter(p0: Point, args: readonly number[], end: Point): ArcCenter {
  let rx = Math.abs(args[0]!);
  let ry = Math.abs(args[1]!);
  const phi = (args[2]! * Math.PI) / 180;
  const sweep = args[4]! !== 0;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx = (p0.x - end.x) / 2;
  const dy = (p0.y - end.y) / 2;
  const x1 = cosPhi * dx + sinPhi * dy;
  const y1 = -sinPhi * dx + cosPhi * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const sides = rx2 * y1 * y1 + ry2 * x1 * x1;
  const sign = (args[3]! !== 0) === sweep ? -1 : 1;
  const factor = sign * Math.sqrt(Math.max(0, (rx2 * ry2 - sides) / sides));
  const cxp = (factor * rx * y1) / ry;
  const cyp = (-factor * ry * x1) / rx;
  const ux = (x1 - cxp) / rx;
  const uy = (y1 - cyp) / ry;
  let delta = vectorAngle(ux, uy, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  return {
    cx: cosPhi * cxp - sinPhi * cyp + (p0.x + end.x) / 2,
    cy: sinPhi * cxp + cosPhi * cyp + (p0.y + end.y) / 2,
    rx,
    ry,
    phi,
    theta1: vectorAngle(1, 0, ux, uy),
    delta,
  };
}

/**
 * SVG elliptical arc as segments. `args` carries `[rx, ry, rotation, large-arc, sweep, x, y]`
 * (`end` is the already-absolute end point). A zero radius or equal points become a straight line.
 */
function arcTo(lineTo: LineTo, p0: Point, args: readonly number[], end: Point): void {
  const flat = args[0] === 0 || args[1] === 0 || (p0.x === end.x && p0.y === end.y);
  if (flat) {
    lineTo(end);
    return;
  }
  const { cx, cy, rx, ry, phi, theta1, delta } = arcCenter(p0, args, end);
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const quarter = Math.PI / 2;
  const steps = Math.max(
    2,
    Math.ceil((Math.abs(delta) / quarter) * ARC_STEPS_PER_QUARTER),
  );
  for (let i = 1; i < steps; i++) {
    const t = theta1 + (delta * i) / steps;
    lineTo({
      x: cosPhi * rx * Math.cos(t) - sinPhi * ry * Math.sin(t) + cx,
      y: sinPhi * rx * Math.cos(t) + cosPhi * ry * Math.sin(t) + cy,
    });
  }
  lineTo(end);
}

function quadTo(lineTo: LineTo, p0: Point, c: Point, p1: Point): void {
  for (let s = 1; s <= CURVE_STEPS; s++) {
    const t = s / CURVE_STEPS;
    const u = 1 - t;
    lineTo({
      x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x,
      y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y,
    });
  }
}

// ---------------------------------------------------------------------------
// Stroke: union of rectangles per segment and circles at the vertices (round caps and joins)

interface StrokeStyle {
  readonly cap: 'butt' | 'round' | 'square';
  readonly join: 'miter' | 'round' | 'bevel';
}

/** Limit of the `miter` corner (like the 2D canvas default): above it the corner becomes `bevel`. */
const MITER_LIMIT = 10;

function circlePolygon(center: Point, radius: number): Polygon {
  return Array.from({ length: CIRCLE_STEPS }, (_, i) => {
    const angle = (Math.PI * 2 * i) / CIRCLE_STEPS;
    return {
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
    };
  });
}

/** The rectangle of a segment, with the `square` cap pushed outward when requested. */
function segmentPolygon(
  a: Point,
  b: Point,
  half: number,
  extendA: boolean,
  extendB: boolean,
) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return null;
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy * half;
  const ny = ux * half;
  const from = extendA ? { x: a.x - ux * half, y: a.y - uy * half } : a;
  const to = extendB ? { x: b.x + ux * half, y: b.y + uy * half } : b;
  return oriented([
    { x: from.x + nx, y: from.y + ny },
    { x: to.x + nx, y: to.y + ny },
    { x: to.x - nx, y: to.y - ny },
    { x: from.x - nx, y: from.y - ny },
  ]);
}

/** The corner between two consecutive segments (a→b, b→c): circle, bevel or square cap. */
function joinPolygon(
  a: Point,
  b: Point,
  c: Point,
  half: number,
  join: StrokeStyle['join'],
): Polygon | null {
  const l1 = Math.hypot(b.x - a.x, b.y - a.y);
  const l2 = Math.hypot(c.x - b.x, c.y - b.y);
  if (l1 === 0 || l2 === 0) return null;
  const d1 = { x: (b.x - a.x) / l1, y: (b.y - a.y) / l1 };
  const d2 = { x: (c.x - b.x) / l2, y: (c.y - b.y) / l2 };
  const cross = d1.x * d2.y - d1.y * d2.x;
  const dot = d1.x * d2.x + d1.y * d2.y;
  if (Math.abs(cross) < 1e-9 && dot > 0) return null;
  if (join === 'round') return circlePolygon(b, half);
  // The turn points to the side of the left normal when `cross` > 0; the outer corner is the opposite.
  const side = cross > 0 ? -1 : 1;
  const p1 = { x: b.x + side * -d1.y * half, y: b.y + side * d1.x * half };
  const p2 = { x: b.x + side * -d2.y * half, y: b.y + side * d2.x * half };
  const ratio = Math.sqrt(2 / Math.max(1e-9, 1 + dot));
  if (join === 'miter' && ratio <= MITER_LIMIT) {
    const k = 1 / (1 + dot);
    const m = {
      x: b.x + side * (-d1.y - d2.y) * half * k,
      y: b.y + side * (d1.x + d2.x) * half * k,
    };
    return oriented([b, p1, m, p2]);
  }
  return oriented([b, p1, p2]);
}

function segmentPolygons(sub: Subpath, half: number, cap: StrokeStyle['cap']): Polygon[] {
  const { points, closed } = sub;
  const count = points.length;
  const segments = closed ? count : count - 1;
  const out: Polygon[] = [];
  for (let i = 0; i < segments; i++) {
    const square = !closed && cap === 'square';
    const poly = segmentPolygon(
      points[i]!,
      points[(i + 1) % count]!,
      half,
      square && i === 0,
      square && i === segments - 1,
    );
    if (poly) out.push(poly);
  }
  return out;
}

/** Closed path whose last point repeats the first: the repeated point is dropped (the closing already links the two). */
function withoutClosingDuplicate(sub: Subpath): Subpath {
  const { points } = sub;
  const last = points[points.length - 1];
  const first = points[0];
  if (!sub.closed || points.length < 3 || !first || !last) return sub;
  if (first.x !== last.x || first.y !== last.y) return sub;
  return { ...sub, points: points.slice(0, -1) };
}

function cornerPolygons(
  sub: Subpath,
  half: number,
  join: StrokeStyle['join'],
): Polygon[] {
  const { points, closed } = sub;
  const count = points.length;
  const corners = closed ? count : count - 2;
  const out: Polygon[] = [];
  for (let i = 0; i < corners; i++) {
    const at = closed ? i : i + 1;
    const poly = joinPolygon(
      points[(at + count - 1) % count]!,
      points[at]!,
      points[(at + 1) % count]!,
      half,
      join,
    );
    if (poly) out.push(poly);
  }
  return out;
}

function capPolygons(sub: Subpath, half: number, cap: StrokeStyle['cap']): Polygon[] {
  const { points, closed } = sub;
  if (closed || cap !== 'round' || points.length < 2) return [];
  return [points[0]!, points[points.length - 1]!].map((p) =>
    oriented(circlePolygon(p, half)),
  );
}

function strokePolygons(
  subpaths: readonly Subpath[],
  width: number,
  style: StrokeStyle = { cap: 'butt', join: 'miter' },
): Polygon[] {
  const half = width / 2;
  return subpaths
    .map(withoutClosingDuplicate)
    .flatMap((sub) => [
      ...segmentPolygons(sub, half, style.cap),
      ...cornerPolygons(sub, half, style.join),
      ...capPolygons(sub, half, style.cap),
    ]);
}

// ---------------------------------------------------------------------------
// Scanline fill with coverage

interface Edge {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly dir: 1 | -1;
}

function blend(
  raster: Raster,
  index: number,
  color: Color,
  coverage: number,
  mode: BlendMode = 'normal',
): void {
  const a = Math.min(1, coverage * color.alpha);
  if (a <= 0) return;
  const { data } = raster;
  const dstA = data[index + 3]! / 255;
  if (mode !== 'normal' && dstA > 0) {
    const out = blendOver(
      mode,
      [data[index]!, data[index + 1]!, data[index + 2]!],
      dstA,
      color.rgb,
      a,
    );
    data[index] = out.rgb[0];
    data[index + 1] = out.rgb[1];
    data[index + 2] = out.rgb[2];
    data[index + 3] = out.alpha * 255;
    return;
  }
  const outA = a + dstA * (1 - a);
  for (let c = 0; c < 3; c++) {
    const src = color.rgb[c]!;
    const dst = data[index + c]!;
    data[index + c] = (src * a + dst * dstA * (1 - a)) / outA;
  }
  data[index + 3] = outA * 255;
}

/**
 * Fills the polygons (in raster pixels) with the even-odd or non-zero rule, within
 * `clip`. The coverage of each pixel comes from `SUBSAMPLES` vertical samples with exact
 * horizontal coverage. `source` is a solid color (the fast path) or a shader, which gives the
 * color of each pixel from its center. `mode` blends it with what the raster holds (`normal` = plain paint).
 */
export function fillPolygons(
  raster: Raster,
  polygons: readonly Polygon[],
  rule: 'nonzero' | 'evenodd',
  source: Color | Shader,
  clip: PixelRect,
  mode: BlendMode = 'normal',
): void {
  const solid = typeof source === 'function' ? undefined : source;
  if (solid !== undefined && solid.alpha <= 0) return;
  const edges: Edge[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const poly of polygons) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      minX = Math.min(minX, a.x);
      maxX = Math.max(maxX, a.x);
      minY = Math.min(minY, a.y);
      maxY = Math.max(maxY, a.y);
      if (a.y === b.y) continue;
      edges.push(
        a.y < b.y
          ? { x0: a.x, y0: a.y, x1: b.x, y1: b.y, dir: 1 }
          : { x0: b.x, y0: b.y, x1: a.x, y1: a.y, dir: -1 },
      );
    }
  }
  if (edges.length === 0) return;
  const bx0 = Math.max(0, Math.floor(clip.x), Math.floor(minX));
  const bx1 = Math.min(raster.width, Math.ceil(clip.x + clip.width), Math.ceil(maxX));
  const by0 = Math.max(0, Math.floor(clip.y), Math.floor(minY));
  const by1 = Math.min(raster.height, Math.ceil(clip.y + clip.height), Math.ceil(maxY));
  if (bx1 <= bx0 || by1 <= by0) return;

  // Edges per row of pixels they touch.
  const buckets: Edge[][] = Array.from({ length: by1 - by0 }, () => []);
  for (const edge of edges) {
    const first = Math.max(by0, Math.floor(edge.y0));
    const last = Math.min(by1 - 1, Math.floor(edge.y1));
    for (let y = first; y <= last; y++) buckets[y - by0]!.push(edge);
  }

  const width = bx1 - bx0;
  const coverage = new Float32Array(width);
  const crossings: { x: number; dir: number }[] = [];
  for (let y = by0; y < by1; y++) {
    const row = buckets[y - by0]!;
    if (row.length === 0) continue;
    coverage.fill(0);
    for (let s = 0; s < SUBSAMPLES; s++) {
      const sy = y + (s + 0.5) / SUBSAMPLES;
      crossings.length = 0;
      for (const e of row) {
        if (sy < e.y0 || sy >= e.y1) continue;
        crossings.push({
          x: e.x0 + ((sy - e.y0) * (e.x1 - e.x0)) / (e.y1 - e.y0),
          dir: e.dir,
        });
      }
      crossings.sort((a, b) => a.x - b.x);
      let winding = 0;
      for (let k = 0; k < crossings.length - 1; k++) {
        winding += crossings[k]!.dir;
        const inside = rule === 'nonzero' ? winding !== 0 : (k + 1) % 2 === 1;
        if (!inside) continue;
        const xa = Math.max(bx0, crossings[k]!.x) - bx0;
        const xb = Math.min(bx1, crossings[k + 1]!.x) - bx0;
        if (xb <= xa) continue;
        const ia = Math.floor(xa);
        const ib = Math.min(width - 1, Math.floor(xb));
        if (ia === ib) {
          coverage[ia] = coverage[ia]! + (xb - xa) / SUBSAMPLES;
        } else {
          coverage[ia] = coverage[ia]! + (ia + 1 - xa) / SUBSAMPLES;
          for (let x = ia + 1; x < ib; x++) coverage[x] = coverage[x]! + 1 / SUBSAMPLES;
          coverage[ib] = coverage[ib]! + (xb - ib) / SUBSAMPLES;
        }
      }
    }
    for (let x = 0; x < width; x++) {
      const c = coverage[x]!;
      if (c <= 0) continue;
      const color = solid ?? (source as Shader)(bx0 + x + 0.5, y + 0.5);
      blend(raster, (y * raster.width + bx0 + x) * 4, color, Math.min(1, c), mode);
    }
  }
}

/** The corner radius moved `d` px inward (negative = outward), not going below 0. */
function shiftRadius(radius: CornerRadius, d: number): CornerRadius {
  const shift = (r: number) => Math.max(0, r - d);
  return typeof radius === 'number'
    ? shift(radius)
    : [shift(radius[0]), shift(radius[1]), shift(radius[2]), shift(radius[3])];
}

/**
 * The outline the stroke traces: `center` is the outline itself; `inside`/`outside` move the
 * center line half a width inward/outward, on frames, rectangles and ellipses (the stroke's
 * band then covers only one side of the outline). The `offset` moves the outline away from the shape, on each
 * side, and adds to the radius of each rounded corner. Paths and lines stay centered.
 */
function alignedShapes(node: SceneNode, shapes: Subpath[]): Subpath[] {
  const stroke = node.stroke;
  if (!stroke) return shapes;
  if (node.type !== 'frame' && node.type !== 'rect' && node.type !== 'ellipse')
    return shapes;
  const offset = stroke.offset ?? 0;
  const align = strokeAlignInset(stroke);
  const d = align - offset;
  if (d === 0) return shapes;
  const width = Math.max(0.01, node.width - 2 * d);
  const height = Math.max(0.01, node.height - 2 * d);
  const points =
    node.type === 'ellipse'
      ? ellipse(width, height)
      : roundedRect(
          width,
          height,
          shiftRadius(strokeRadius(stroke, node.cornerRadius), align),
        );
  return [{ points: points.map((p) => ({ x: p.x + d, y: p.y + d })), closed: true }];
}

/** A frame, rect, ellipse or path: the nodes whose own outline carries an inner shadow. */
function hasOutline(node: SceneNode): boolean {
  return ['frame', 'rect', 'ellipse', 'path'].includes(node.type);
}

/** A set of subpaths filled together under one fill rule (an inner shadow's outline or hole). */
interface FillLayer {
  readonly shapes: Subpath[];
  readonly rule: 'nonzero' | 'evenodd';
}

/** The shadows the node draws: the list on frame, rect and ellipse; on other types, the first outer one (like the app). */
function castingEffects(node: SceneNode): readonly Shadow[] {
  const boxed = node.type === 'frame' || node.type === 'rect' || node.type === 'ellipse';
  if (boxed) return node.effects;
  const outer = node.effects.filter((e) => !e.inner).slice(0, 1);
  // A path keeps every inner shadow (drawn above the fill, by `innerShadows`); it casts only the outer one.
  return node.type === 'path'
    ? [...outer, ...node.effects.filter((e) => e.inner)]
    : outer;
}

/**
 * The shape the shadow draws: the node's, grown (or shrunk) by `spread` on each side, with the
 * radii plus `spread`, on a `frame`, `rect` or `ellipse`; on other nodes `spread` does not apply.
 * Empty when the shrunk shape disappears.
 */
function spreadShapes(node: SceneNode, shapes: Subpath[], spread: number): Subpath[] {
  if (spread === 0) return shapes;
  const width = node.width + 2 * spread;
  const height = node.height + 2 * spread;
  const place = (points: Point[]): Subpath[] => [
    { points: points.map((p) => ({ x: p.x - spread, y: p.y - spread })), closed: true },
  ];
  switch (node.type) {
    case 'frame':
    case 'rect':
      return width > 0 && height > 0
        ? place(roundedRect(width, height, spreadRadius(node.cornerRadius, spread)))
        : [];
    case 'ellipse':
      return width > 0 && height > 0 ? place(ellipse(width, height)) : [];
    default:
      return shapes;
  }
}

// ---------------------------------------------------------------------------
// Cena

/** The band of the cut text: the box's width, horizontally; vertically nothing is cut. */
function cutStrip(node: TextNode): Polygon {
  return [
    { x: 0, y: -CUT_REACH },
    { x: node.width, y: -CUT_REACH },
    { x: node.width, y: CUT_REACH },
    { x: 0, y: CUT_REACH },
  ];
}

/**
 * Puts back a layer that was painted over a copy of the raster region at `origin`: each pixel is the mix of
 * the raster's and the layer's, weighted by the mask's coverage (premultiplied, so it equals a plain
 * source-over for a layer of plain paints).
 */
function mixLayer(raster: Raster, layer: Raster, mask: Raster, origin: Point): void {
  for (let y = 0; y < layer.height; y++) {
    for (let x = 0; x < layer.width; x++) {
      const at = (y * layer.width + x) * 4;
      const covered = mask.data[at + 3]! / 255;
      if (covered <= 0) continue;
      const into = ((y + origin.y) * raster.width + x + origin.x) * 4;
      const rasterA = raster.data[into + 3]! / 255;
      const layerA = layer.data[at + 3]! / 255;
      const a = rasterA * (1 - covered) + layerA * covered;
      if (a <= 0) continue;
      for (let c = 0; c < 3; c++) {
        raster.data[into + c] =
          (raster.data[into + c]! * rasterA * (1 - covered) +
            layer.data[at + c]! * layerA * covered) /
          a;
      }
      raster.data[into + 3] = a * 255;
    }
  }
}

const INITIALS_COLOR = '#ffffff';

/** The decoded package image of an `asset` of one specialization's package. */
type ImageLookup = (asset: string) => Raster | undefined;

/** The decoded photo of a person's file (absent = the initials). */
type PhotoLookup = (person: string, photo: string) => Raster | undefined;

class Painter {
  constructor(
    private readonly raster: Raster,
    private readonly measure: TextMeasurer,
    private readonly scale: number,
    private readonly fonts?: FontBook,
    /** The package image of an `asset` for the drawing's specialization (absent = the placeholder). */
    private readonly images?: ImageLookup,
    /**
     * Some node of the call has a `blendMode`: a layer (`masked`) is then painted over a copy of its backdrop,
     * so the shapes it holds blend with what is under them. Without it the layer is composed as always.
     */
    private readonly blending = false,
    /** The photo of a mention chip's person (stage #4537, C4). */
    private readonly photos?: PhotoLookup,
  ) {}

  /** The effective `blendMode` of the node being painted: its nearest ancestor-or-self that is not `normal`. */
  private mode: BlendMode = 'normal';

  paint(node: SceneNode, parent: Matrix, opacity: number, clip: PixelRect): void {
    const outer = this.mode;
    if (node.blendMode !== undefined && node.blendMode !== 'normal')
      this.mode = node.blendMode;
    try {
      this.paintNode(node, parent, opacity, clip);
    } finally {
      this.mode = outer;
    }
  }

  private paintNode(
    node: SceneNode,
    parent: Matrix,
    opacity: number,
    clip: PixelRect,
  ): void {
    // `scale` 0 draws nothing.
    if (!node.visible || node.scale === 0) return;
    const matrix = multiply(parent, nodeMatrix(node));
    const alpha = opacity * node.opacity;
    if (alpha <= 0) return;

    const shapes = this.shapes(node);
    this.shadows(node, shapes, matrix, alpha, clip);
    this.backdropBlur(node, shapes, matrix, alpha, clip);
    const rule = node.type === 'path' ? node.fillRule : 'nonzero';
    // An open line has no interior: only the stroke.
    const fillable = node.type !== 'line' || node.closed;
    if (fillable && node.type !== 'text') {
      for (const paint of node.fills) {
        if (this.packageImage(node, paint, matrix, alpha, clip)) continue;
        const source = fillSource(paint, matrix, alpha);
        if (source === null) continue;
        this.fill(
          shapes.map((s) => s.points),
          matrix,
          rule,
          source,
          alpha,
          clip,
        );
      }
    }
    this.innerShadows(node, shapes, matrix, alpha, clip);
    this.strokeNode(node, shapes, matrix, alpha, clip);
    if (node.type === 'text') this.text(node, matrix, alpha, clip);

    if (node.type === 'group' && node.clipPath) {
      this.paintClipped(node, node.clipPath, matrix, alpha, clip);
      return;
    }
    if (node.type === 'frame' || node.type === 'group') {
      let childClip = clip;
      if (node.type === 'frame' && node.clip) {
        // With a radius, the enlarged clip (shadow, stroke) applies only to the frame: the children come out by the shape.
        const box = hasRadius(node.cornerRadius) ? undefined : node.clipBox;
        const rect = box
          ? [
              { x: box.x, y: box.y },
              { x: box.x + box.width, y: box.y },
              { x: box.x + box.width, y: box.y + box.height },
              { x: box.x, y: box.y + box.height },
            ]
          : roundedRect(node.width, node.height, node.cornerRadius);
        const corners = this.toRaster(rect, matrix);
        childClip = intersect(clip, bounds(corners));
        // The straight clip only serves a straight frame without a radius: with a radius, it clips by the shape (like the app).
        if (!isAxisAligned(matrix) || (!box && hasRadius(node.cornerRadius))) {
          this.paintTurned(node, matrix, alpha, childClip, corners);
          return;
        }
      }
      this.paintChildren(node, matrix, alpha, childClip);
      if (node.type === 'group') this.glyphInnerShadows(node, matrix, alpha, childClip);
    }
  }

  /**
   * The children of a frame or group: through the mask of the frame's `clipPath`, when it has one (the frame's own
   * shapes are already painted, whole), or straight.
   */
  private paintChildren(
    node: FrameNode | GroupNode,
    matrix: Matrix,
    alpha: number,
    clip: PixelRect,
  ): void {
    if (node.type === 'frame' && node.clipPath) {
      this.paintClipped(node, node.clipPath, matrix, alpha, clip);
      return;
    }
    for (const child of node.children) this.paint(child, matrix, alpha, clip);
  }

  /**
   * Paints `node` cut by each of the `shapes` (polygons in raster pixels): one coverage mask per
   * shape, nested, so the result is the intersection. The slot child with a rounded `clipShape`.
   */
  paintThrough(
    node: SceneNode,
    matrix: Matrix,
    clip: PixelRect,
    shapes: readonly Polygon[],
  ): void {
    const [mask, ...rest] = shapes;
    if (mask === undefined) {
      this.paint(node, matrix, 1, clip);
      return;
    }
    this.masked([mask], clip, (inner, shift, area) => {
      const moved = rest.map((poly) => poly.map((p) => apply(shift, p)));
      inner.paintThrough(node, multiply(shift, matrix), area, moved);
    });
  }

  /**
   * The children of an icon group or of a frame with a `clipPath`: painted on a separate layer and composed by the
   * coverage of the clip's flattened subpaths, under its fill rule (the path's matrix is `viewBox` to box, mirrored
   * in `rtl`; a frame's, with the frame's own matrix, rotation and scale included). The `clip` passed in is the
   * frame's box clip already, so the children see both.
   */
  private paintClipped(
    node: FrameNode | GroupNode,
    clipPath: ClipPath,
    matrix: Matrix,
    alpha: number,
    clip: PixelRect,
  ): void {
    const into = multiply(matrix, clipPath.transform);
    const masks = flattenPath(clipPath.d).map((sub) => this.toRaster(sub.points, into));
    // A clip with no area (a path that is not a shape) clips everything, like the app's.
    if (masks.length === 0) return;
    this.masked(
      masks,
      clip,
      (inner, shift, area) => {
        const moved = multiply(shift, matrix);
        for (const child of node.children) inner.paint(child, moved, alpha, area);
        if (node.type === 'group') inner.glyphInnerShadows(node, moved, alpha, area);
      },
      clipPath.fillRule,
    );
  }

  /**
   * The children of a frame with a rotated `clip`: painted on a separate layer and composed by the
   * coverage of the rotated rectangle (the straight clip only serves axis-aligned frames).
   */
  private paintTurned(
    node: FrameNode | GroupNode,
    matrix: Matrix,
    alpha: number,
    clip: PixelRect,
    corners: Polygon,
  ): void {
    this.masked([corners], clip, (inner, shift, area) => {
      inner.paintChildren(node, multiply(shift, matrix), alpha, area);
    });
  }

  /**
   * Paints with `draw` on a layer the size of the region (`clip` ∩ box of the `masks`) and composes the
   * result by the coverage of the `masks` polygons under `rule` (the frame's clip is one polygon, an
   * icon's `clip` has several subpaths and a fill rule): a clip that is not straight. `draw` receives the
   * layer's painter, the translation that takes the raster to the layer (multiply it into the matrices) and the
   * region in layer coordinates.
   */
  private masked(
    masks: readonly Polygon[],
    clip: PixelRect,
    draw: (painter: Painter, shift: Matrix, area: PixelRect) => void,
    rule: 'nonzero' | 'evenodd' = 'nonzero',
  ): void {
    const { raster } = this;
    const region = intersect(clip, bounds(masks.flat()));
    const x0 = Math.max(0, Math.floor(region.x));
    const y0 = Math.max(0, Math.floor(region.y));
    const x1 = Math.min(raster.width, Math.ceil(region.x + region.width));
    const y1 = Math.min(raster.height, Math.ceil(region.y + region.height));
    if (x1 <= x0 || y1 <= y0) return;
    const [width, height] = [x1 - x0, y1 - y0];
    // With a blend in the call the layer starts as a copy of the backdrop, so a shape that blends sees it.
    const layer = this.blending
      ? crop(raster, { x: x0, y: y0, width, height })
      : createRaster(width, height);
    const inner = new Painter(
      layer,
      this.measure,
      this.scale,
      this.fonts,
      this.images,
      this.blending,
      this.photos,
    );
    inner.mode = this.mode;
    draw(inner, translate(-x0, -y0), {
      x: region.x - x0,
      y: region.y - y0,
      width: region.width,
      height: region.height,
    });
    const coverage = createRaster(width, height);
    const shifted = masks.map((mask) => mask.map((p) => ({ x: p.x - x0, y: p.y - y0 })));
    const whole = { x: 0, y: 0, width, height };
    fillPolygons(coverage, shifted, rule, { rgb: [0, 0, 0], alpha: 1 }, whole);
    if (this.blending) {
      mixLayer(raster, layer, coverage, { x: x0, y: y0 });
      return;
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4;
        const covered = coverage.data[at + 3]! / 255;
        if (covered <= 0 || layer.data[at + 3]! === 0) continue;
        const rgb: Rgb = [layer.data[at]!, layer.data[at + 1]!, layer.data[at + 2]!];
        const into = ((y + y0) * raster.width + x + x0) * 4;
        blend(raster, into, { rgb, alpha: layer.data[at + 3]! / 255 }, covered);
      }
    }
  }

  /** The node's stroke: outline with `align`, dashes, `cap`/`join` or the requested `sides`. */
  private strokeNode(
    node: SceneNode,
    shapes: Subpath[],
    matrix: Matrix,
    alpha: number,
    clip: PixelRect,
  ): void {
    if (!node.stroke || node.stroke.width <= 0) return;
    const color = firstColor(node.stroke.paints);
    if (color === null) return;
    const width = strokeWidth(node.stroke, matrix, this.scale);
    const style: StrokeStyle = {
      cap: node.stroke.cap ?? 'butt',
      join: node.stroke.join ?? 'miter',
    };
    const base = this.strokeLines(node, shapes, matrix, { color, alpha, clip });
    const dash = node.stroke.dash;
    const lines = dash && dash.length > 0 ? dashPaths(base, dash) : base;
    this.fill(strokePolygons(lines, width, style), matrix, 'nonzero', color, alpha, clip);
  }

  /**
   * The lines the stroke traces (sides, gaps or the aligned outline). The sides that follow a corner
   * arc are polygons, so they are filled here instead of returned.
   */
  private strokeLines(
    node: SceneNode,
    shapes: Subpath[],
    matrix: Matrix,
    paint: { color: Color; alpha: number; clip: PixelRect },
  ): Subpath[] {
    const sides = this.sideStrokes(node);
    if (!sides) return this.gapLines(node) ?? alignedShapes(node, shapes);
    this.fill(sides.bands, matrix, 'nonzero', paint.color, paint.alpha, paint.clip);
    return sides.lines.map((points) => ({ points, closed: false }));
  }

  /** Shadow (`effects`, not the inner one): the node's shape blurred and shifted, beneath the node. */
  private shadows(
    node: SceneNode,
    shapes: Subpath[],
    matrix: Matrix,
    alpha: number,
    clip: PixelRect,
  ): void {
    if (node.type === 'text' || shapes.length === 0) return;
    // The first shadow in the list stays on top: the last one is painted first.
    const effects = castingEffects(node);
    for (const shadow of [...effects].reverse()) {
      const color = parseColor(shadow.color);
      if (shadow.inner || color === null) continue;
      const casting = spreadShapes(node, shapes, shadow.spread ?? 0);
      if (casting.length === 0) continue;
      const rule = node.type === 'path' ? node.fillRule : 'nonzero';
      this.shadow(casting, shadow, matrix, { rule, color, alpha, clip });
    }
  }

  /**
   * The inner shadows (CSS `inset`) of a `frame`, `rect` or `ellipse`, above the fill and below the
   * stroke: the first of the list stays on top, so the last one is painted first.
   */
  private innerShadows(
    node: SceneNode,
    shapes: Subpath[],
    matrix: Matrix,
    alpha: number,
    clip: PixelRect,
  ): void {
    if (!hasOutline(node) || shapes.length === 0) return;
    for (const shadow of [...node.effects].reverse()) {
      const color = parseColor(shadow.color);
      if (shadow.inner && color !== null)
        this.innerShadowOf(node, shapes, shadow, matrix, { color, alpha, clip });
    }
  }

  /** One inner shadow of a boxed shape or a path (a path keeps its hole: no `spread`). */
  private innerShadowOf(
    node: SceneNode,
    shapes: Subpath[],
    shadow: Shadow,
    matrix: Matrix,
    paint: { color: Color; alpha: number; clip: PixelRect },
  ): void {
    const rule = node.type === 'path' ? node.fillRule : 'nonzero';
    const hole =
      node.type === 'path' ? shapes : spreadShapes(node, shapes, -(shadow.spread ?? 0));
    this.innerShadow([{ shapes, rule }], [{ shapes: hole, rule }], shadow, matrix, paint);
  }

  /**
   * The inner shadows of an icon (a group with `path` children), over its glyphs: the hole and the
   * inside are the union of the paths, each with its fill rule, in the group's space.
   */
  private glyphInnerShadows(
    node: GroupNode,
    matrix: Matrix,
    alpha: number,
    clip: PixelRect,
  ): void {
    if (!node.effects.some((e) => e.inner)) return;
    const layers: FillLayer[] = node.children.flatMap((child) =>
      child.type === 'path'
        ? [
            {
              shapes: flattenPath(child.d).map((sub) => ({
                ...sub,
                points: sub.points.map((p) => apply(nodeMatrix(child), p)),
              })),
              rule: child.fillRule,
            },
          ]
        : [],
    );
    if (layers.length === 0) return;
    for (const shadow of [...node.effects].reverse()) {
      const color = parseColor(shadow.color);
      if (!shadow.inner || color === null) continue;
      this.innerShadow(layers, layers, shadow, matrix, { color, alpha, clip });
    }
  }

  /**
   * One inner shadow: the inverted mask of the hole (the `holes` layers, shifted by the offset),
   * blurred and multiplied by the coverage of the `layers`.
   */
  private innerShadow(
    layers: readonly FillLayer[],
    holes: readonly FillLayer[],
    shadow: Shadow,
    matrix: Matrix,
    paint: { color: Color; alpha: number; clip: PixelRect },
  ): void {
    const [a, b, c, d] = matrix;
    const ratio = Math.sqrt(Math.abs(a * d - b * c)) / this.scale;
    const nodeScale = Math.abs(ratio - 1) < 1e-9 || !Number.isFinite(ratio) ? 1 : ratio;
    const scale = this.scale * nodeScale;
    const sigma = (shadow.blur * scale) / 2;
    const margin = Math.ceil(sigma * 3) + 2;
    const toRaster = (layer: FillLayer, dx: number, dy: number): Polygon[] =>
      layer.shapes.map((sub) =>
        this.toRaster(
          sub.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
          matrix,
        ),
      );
    const outline = layers.map((layer) => toRaster(layer, 0, 0));
    const hole = holes.map((layer) => toRaster(layer, shadow.offset.x, shadow.offset.y));
    const edge = bounds(outline.flat(2));
    const box: PixelRect = {
      x: Math.floor(edge.x) - margin,
      y: Math.floor(edge.y) - margin,
      width: Math.ceil(edge.width) + 2 * margin,
      height: Math.ceil(edge.height) + 2 * margin,
    };
    if (box.width * box.height > MAX_SHADOW_PIXELS) return;
    const whole: PixelRect = { x: 0, y: 0, width: box.width, height: box.height };
    // The union of the layers' coverage, each under its own fill rule.
    const coverage = (
      polygons: Polygon[][],
      rules: readonly FillLayer[],
    ): Float32Array => {
      const mask = new Float32Array(box.width * box.height);
      polygons.forEach((polys, i) => {
        const temp = createRaster(box.width, box.height);
        fillPolygons(
          temp,
          polys.map((poly) => poly.map((p) => ({ x: p.x - box.x, y: p.y - box.y }))),
          rules[i]!.rule,
          { rgb: [0, 0, 0], alpha: 1 },
          whole,
        );
        for (let k = 0; k < mask.length; k++)
          mask[k] = Math.max(mask[k]!, temp.data[k * 4 + 3]! / 255);
      });
      return mask;
    };
    compositeInnerShadow(
      this.raster,
      { hole: coverage(hole, holes), inside: coverage(outline, layers) },
      box,
      sigma,
      { rgb: paint.color.rgb, alpha: paint.color.alpha * paint.alpha },
      paint.clip,
      this.mode,
    );
  }

  /**
   * `backdropBlur` on a `frame` or `rect`: what is already on the raster under the node's outline is
   * blurred (sigma = `backdropBlur` × the node's scale, like CSS `backdrop-filter: blur()`) and put
   * back by the outline's coverage, before the node's own fill.
   */
  private backdropBlur(
    node: SceneNode,
    shapes: Subpath[],
    matrix: Matrix,
    alpha: number,
    clip: PixelRect,
  ): void {
    if ((node.type !== 'frame' && node.type !== 'rect') || shapes.length === 0) return;
    const sigma = (node.backdropBlur ?? 0) * this.nodeScale(matrix);
    if (!(sigma > 0)) return;
    const polygons = shapes.map((sub) => this.toRaster(sub.points, matrix));
    const edge = bounds(polygons.flat());
    const margin = Math.ceil(sigma * 3) + 2;
    const x0 = Math.max(0, Math.floor(edge.x) - margin);
    const y0 = Math.max(0, Math.floor(edge.y) - margin);
    const x1 = Math.min(this.raster.width, Math.ceil(edge.x + edge.width) + margin);
    const y1 = Math.min(this.raster.height, Math.ceil(edge.y + edge.height) + margin);
    const box: PixelRect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    if (box.width <= 0 || box.height <= 0 || box.width * box.height > MAX_SHADOW_PIXELS)
      return;
    const blurred = createRaster(box.width, box.height);
    for (let row = 0; row < box.height; row++) {
      const from = ((box.y + row) * this.raster.width + box.x) * 4;
      blurred.data.set(
        this.raster.data.subarray(from, from + box.width * 4),
        row * box.width * 4,
      );
    }
    blurRgba(blurred.data, box.width, box.height, sigma);
    const cover = createRaster(box.width, box.height);
    const local = { x: 0, y: 0, width: box.width, height: box.height };
    fillPolygons(
      cover,
      polygons.map((poly) => poly.map((p) => ({ x: p.x - box.x, y: p.y - box.y }))),
      'nonzero',
      { rgb: [0, 0, 0], alpha: 1 },
      local,
    );
    this.mixBlurred(blurred, cover, box, alpha, clip);
  }

  /**
   * Mixes `blurred` into the raster pixels of `box` (inside `clip`), weighted by the coverage `cover` times
   * the node's effective opacity `alpha` (1 replaces the backdrop; below 1 it is a*blur + (1-a)*original).
   */
  private mixBlurred(
    blurred: Raster,
    cover: Raster,
    box: PixelRect,
    alpha: number,
    clip: PixelRect,
  ): void {
    const rx0 = Math.max(box.x, Math.floor(clip.x));
    const ry0 = Math.max(box.y, Math.floor(clip.y));
    const rx1 = Math.min(box.x + box.width, Math.ceil(clip.x + clip.width));
    const ry1 = Math.min(box.y + box.height, Math.ceil(clip.y + clip.height));
    const out = this.raster.data;
    for (let y = ry0; y < ry1; y++) {
      for (let x = rx0; x < rx1; x++) {
        const j = ((y - box.y) * box.width + (x - box.x)) * 4;
        const k = (cover.data[j + 3]! / 255) * alpha;
        if (k <= 0) continue;
        const i = (y * this.raster.width + x) * 4;
        const dstA = out[i + 3]! / 255;
        const srcA = blurred.data[j + 3]! / 255;
        const a = srcA * k + dstA * (1 - k);
        for (let c = 0; c < 3; c++) {
          const mixed = blurred.data[j + c]! * srcA * k + out[i + c]! * dstA * (1 - k);
          out[i + c] = a > 0 ? mixed / a : 0;
        }
        out[i + 3] = a * 255;
      }
    }
  }

  /** The node's own scale (and its ancestors') over the painter's: 1 without a node `scale`. */
  private nodeScale(matrix: Matrix): number {
    const [a, b, c, d] = matrix;
    const ratio = Math.sqrt(Math.abs(a * d - b * c)) / this.scale;
    return (
      this.scale * (Math.abs(ratio - 1) < 1e-9 || !Number.isFinite(ratio) ? 1 : ratio)
    );
  }

  /** One shadow: the shape's mask (`casting`), blurred and shifted, composed onto the raster. */
  private shadow(
    casting: Subpath[],
    shadow: Shadow,
    matrix: Matrix,
    paint: { rule: 'nonzero' | 'evenodd'; color: Color; alpha: number; clip: PixelRect },
  ): void {
    const polygons = casting.map((sub) => this.toRaster(sub.points, matrix));
    // The shadow follows the node's own scale (and its ancestors'), like the Konva one: the matrix's
    // pixels per unit over the painter's (the view and the density), which is 1 without a node `scale`.
    const scale = this.nodeScale(matrix);
    const sigma = (shadow.blur * scale) / 2;
    const margin = Math.ceil(sigma * 3) + 2;
    const edge = bounds(polygons.flat());
    const box: PixelRect = {
      x: Math.floor(edge.x) - margin,
      y: Math.floor(edge.y) - margin,
      width: Math.ceil(edge.width) + 2 * margin,
      height: Math.ceil(edge.height) + 2 * margin,
    };
    if (box.width * box.height > MAX_SHADOW_PIXELS) return;
    const temp = createRaster(box.width, box.height);
    fillPolygons(
      temp,
      polygons.map((poly) => poly.map((p) => ({ x: p.x - box.x, y: p.y - box.y }))),
      paint.rule,
      { rgb: [0, 0, 0], alpha: 1 },
      { x: 0, y: 0, width: box.width, height: box.height },
    );
    const mask = new Float32Array(box.width * box.height);
    for (let i = 0; i < mask.length; i++) mask[i] = temp.data[i * 4 + 3]! / 255;
    compositeShadow(
      this.raster,
      mask,
      box,
      sigma,
      { dx: shadow.offset.x * scale, dy: shadow.offset.y * scale },
      { rgb: paint.color.rgb, alpha: paint.color.alpha * paint.alpha },
      paint.clip,
      this.mode,
    );
  }

  /** `stroke.gap` on a `frame`/`rect`: the outline with the corner radius, interrupted at the gaps. */
  private gapLines(node: SceneNode): Subpath[] | null {
    if ((node.type !== 'frame' && node.type !== 'rect') || !node.stroke?.gaps?.length)
      return null;
    const lines = gapOutlines(node.stroke, node.width, node.height, node.cornerRadius);
    return lines.length > 0 ? lines.map((points) => ({ points, closed: false })) : null;
  }

  /**
   * `stroke.sides` on a `frame`/`rect`: straight lines (a side with no rounded corner, or with `dash`)
   * and the band polygons that follow the corner arcs, from the model.
   */
  private sideStrokes(
    node: SceneNode,
  ): { lines: Point[][]; bands: readonly Polygon[] } | null {
    if ((node.type !== 'frame' && node.type !== 'rect') || !node.stroke) return null;
    // Without `stroke.sides` (or with all four, which the scene does not carry) the stroke is the whole outline.
    if (!node.stroke.sides) return null;
    const { lines, bands } = sideStrokes(
      node.stroke,
      node.width,
      node.height,
      node.cornerRadius,
    );
    return {
      lines: lines.map((seg) => [
        { x: seg.x1, y: seg.y1 },
        { x: seg.x2, y: seg.y2 },
      ]),
      bands,
    };
  }

  private toRaster(points: Polygon, matrix: Matrix): Point[] {
    return points.map((p) => apply(matrix, p));
  }

  /** The node's outlines in local space (the base of the fill and the stroke). */
  private shapes(node: SceneNode): Subpath[] {
    switch (node.type) {
      case 'frame':
      case 'rect':
        return [
          {
            points: roundedRect(node.width, node.height, node.cornerRadius),
            closed: true,
          },
        ];
      case 'ellipse':
        return [{ points: ellipse(node.width, node.height), closed: true }];
      case 'line':
        return node.points.length > 1
          ? [{ points: [...node.points], closed: node.closed }]
          : [];
      case 'path':
        return flattenPath(node.d);
      case 'unknown':
        return [{ points: roundedRect(node.width, node.height, 0), closed: true }];
      case 'group':
      case 'text':
        return [];
    }
  }

  /**
   * Paints an `image` paint with a package `asset` whose pixels the view holds: the image is sampled
   * into its own box (`fit`), rounded by the node's radius like the app's image. Only a `rect` takes the
   * image (as in the app, where any other shape draws the placeholder). `false` = not a package image
   * the view holds (the caller paints the placeholder).
   */
  private packageImage(
    node: SceneNode,
    paint: Paint,
    matrix: Matrix,
    opacity: number,
    clip: PixelRect,
  ): boolean {
    if (node.type !== 'rect' || paint.type !== 'image' || paint.asset === undefined) {
      return false;
    }
    const raster = this.images?.(paint.asset);
    if (raster === undefined) return false;
    const source = imageShader(
      paint,
      raster,
      { width: node.width, height: node.height },
      matrix,
      opacity,
    );
    if (source === null) return true;
    const { placed } = source;
    const outline = roundedRect(placed.width, placed.height, node.cornerRadius).map(
      (p) => ({ x: p.x + placed.x, y: p.y + placed.y }),
    );
    this.fill([outline], matrix, 'nonzero', source.shader, opacity, clip);
    return true;
  }

  private fill(
    polygons: readonly Polygon[],
    matrix: Matrix,
    rule: 'nonzero' | 'evenodd',
    source: Color | Shader,
    opacity: number,
    clip: PixelRect,
  ): void {
    if (polygons.length === 0) return;
    fillPolygons(
      this.raster,
      polygons.map((poly) => this.toRaster(poly, matrix)),
      rule,
      // A shader already carries the opacity (`fillSource`).
      typeof source === 'function'
        ? source
        : { rgb: source.rgb, alpha: source.alpha * opacity },
      clip,
      this.mode,
    );
  }

  /** Text: the font's glyphs (with `fonts`) or bars, one per line, in the text color. */
  private text(node: TextNode, matrix: Matrix, opacity: number, clip: PixelRect): void {
    if (node.text !== '') this.textBody(node, matrix, opacity, clip);
    // A text whose only runs are icons has no `text` and still draws them.
    this.runIcons(node, matrix, opacity, clip);
    this.runAvatars(node, matrix, opacity, clip);
  }

  private textBody(
    node: TextNode,
    matrix: Matrix,
    opacity: number,
    clip: PixelRect,
  ): void {
    if (this.fonts) {
      this.glyphText(node, matrix, opacity, clip, this.fonts);
      return;
    }
    if (node.runLayout) {
      this.richText(node, matrix, opacity, clip);
      return;
    }
    const color = firstColor(node.fills);
    if (color === null) return;
    const bars = textBars(node, this.measure);
    this.fill(bars.map(barPolygon), matrix, 'nonzero', color, opacity, clip);
  }

  /**
   * The inline icons of a rich text: each group painted like a scene group, moved to its piece's
   * box. The cut of a `wrap: none` text that goes past its box applies to them as to the glyphs
   * (an axis-aligned one only).
   */
  private runIcons(
    node: TextNode,
    matrix: Matrix,
    opacity: number,
    clip: PixelRect,
  ): void {
    const placements = this.fonts ? iconInk(node, this.fonts) : iconPlacements(node);
    if (placements.length === 0) return;
    const area =
      cutsText(node) && isAxisAligned(matrix)
        ? intersect(clip, bounds(this.toRaster(cutStrip(node), matrix)))
        : clip;
    for (const { icon, x, y } of placements)
      this.paint(icon, multiply(matrix, translate(x, y)), opacity, area);
  }

  /**
   * The avatars of a rich text's mention chips (stage #4537, C4): a circle in the person's color, then the photo
   * (cover, clipped to the circle) when the view holds it, or the white initials. Drawn over the chip's background.
   */
  private runAvatars(
    node: TextNode,
    matrix: Matrix,
    opacity: number,
    clip: PixelRect,
  ): void {
    const avatars = this.fonts
      ? avatarInk(node, this.fonts)
      : avatarPlacements(node).map((a) => ({ ...a, initials: [] as Polygon[] }));
    if (avatars.length === 0) return;
    const area =
      cutsText(node) && isAxisAligned(matrix)
        ? intersect(clip, bounds(this.toRaster(cutStrip(node), matrix)))
        : clip;
    for (const { avatar, x, y, initials } of avatars)
      this.avatar(avatar, x, y, initials, matrix, opacity, area);
  }

  private avatar(
    avatar: NonNullable<SceneTextRun['avatar']>,
    x: number,
    y: number,
    initials: readonly Polygon[],
    matrix: Matrix,
    opacity: number,
    area: PixelRect,
  ): void {
    const disc = ellipse(avatar.diameter, avatar.diameter).map((p) => ({
      x: p.x + x,
      y: p.y + y,
    }));
    const color = parseColor(avatar.color);
    if (color === null) return;
    this.fill([disc], matrix, 'nonzero', color, opacity, area);
    const photo =
      avatar.person !== '' && avatar.photo !== ''
        ? this.photos?.(avatar.person, avatar.photo)
        : undefined;
    if (photo !== undefined) {
      const box = { width: avatar.diameter, height: avatar.diameter };
      const source = imageShader(
        { type: 'image', fit: 'cover' },
        photo,
        box,
        multiply(matrix, translate(x, y)),
        opacity,
      );
      if (source !== null)
        this.fill([disc], matrix, 'nonzero', source.shader, opacity, area);
      return;
    }
    const white = parseColor(INITIALS_COLOR);
    if (white !== null) this.fill(initials, matrix, 'nonzero', white, opacity, area);
  }

  /** The text's glyphs (and the chips' background), each run in its own color. */
  private glyphText(
    node: TextNode,
    matrix: Matrix,
    opacity: number,
    clip: PixelRect,
    fonts: FontBook,
  ): void {
    const ink = textInk(node, this.measure, fonts);
    const own = firstColor(node.fills);
    // `wrap: none` without `ellipsis` in a fixed box: the glyph that goes past the box is cut per pixel.
    if (!cutsText(node)) return this.drawInk(ink, own, matrix, opacity, clip);
    const strip = this.toRaster(cutStrip(node), matrix);
    if (isAxisAligned(matrix))
      return this.drawInk(ink, own, matrix, opacity, intersect(clip, bounds(strip)));
    // Rotated text: the cut band is a rotated rectangle, which only a mask clips.
    this.masked([strip], clip, (inner, shift, area) =>
      inner.drawInk(ink, own, multiply(shift, matrix), opacity, area),
    );
  }

  /** The ink polygons (chip background and glyphs), each in its own color, within `area`. */
  private drawInk(
    ink: ReturnType<typeof textInk>,
    own: Color | null,
    matrix: Matrix,
    opacity: number,
    area: PixelRect,
  ): void {
    for (const box of ink.boxes) {
      const color = parseColor(box.color);
      if (color === null) continue;
      const poly = roundedRect(box.width, box.height, box.radius).map((p) => ({
        x: p.x + box.x,
        y: p.y + box.y,
      }));
      this.fill([poly], matrix, 'nonzero', color, opacity, area);
    }
    for (const glyphs of ink.glyphs) {
      const color = glyphs.color === undefined ? own : parseColor(glyphs.color);
      if (color !== null)
        this.fill(glyphs.polygons, matrix, 'nonzero', color, opacity, area);
    }
  }

  /** Rich text: each chip's background and one bar per piece of text, in order, each in its own color. */
  private richText(
    node: TextNode,
    matrix: Matrix,
    opacity: number,
    clip: PixelRect,
  ): void {
    for (const bar of textBars(node, this.measure)) {
      const color = bar.color === undefined ? null : parseColor(bar.color);
      if (color !== null)
        this.fill([barPolygon(bar)], matrix, 'nonzero', color, opacity, clip);
    }
  }
}

function barPolygon(b: PixelRect): Polygon {
  return [
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height },
    { x: b.x, y: b.y + b.height },
  ];
}

/**
 * Stroke width in local space, with a minimum of 1 output px. `scale: false` fixes the width
 * in output pixels (like `strokeScaleEnabled(false)` in the app), at any scale or transformation.
 */
function strokeWidth(
  stroke: NonNullable<SceneNode['stroke']>,
  matrix: Matrix,
  scale: number,
): number {
  if (stroke.scale !== false) return Math.max(stroke.width, 1 / scale);
  const unit = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]));
  return unit > 0 ? Math.max(stroke.width, 1) / unit : stroke.width;
}

function firstColor(paints: readonly Paint[]): Color | null {
  for (const paint of paints) {
    const color = paintColor(paint);
    if (color !== null) return color;
  }
  return null;
}

/** Box containing the points; a simple loop, because `Math.min(...xs)` overflows the stack with many points. */
export function bounds(points: readonly Point[]): PixelRect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** The matrix only scales and translates (or rotates in 90° steps): a rectangle stays axis-aligned. */
function isAxisAligned(m: Matrix): boolean {
  const flat = (a: number, b: number) => Math.abs(a) < 1e-9 * (Math.abs(b) + 1);
  return (flat(m[1], m[0]) && flat(m[2], m[3])) || (flat(m[0], m[1]) && flat(m[3], m[2]));
}

function intersect(a: PixelRect, b: PixelRect): PixelRect {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width);
  const y1 = Math.min(a.y + a.height, b.y + b.height);
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

/** Fraction (of the width and height) of each anchor's point of the drawing in screen pixels. */
const ANCHOR_FRACTION: Record<ScreenAnchor, readonly [number, number]> = {
  'top-left': [0, 0],
  top: [0.5, 0],
  'top-right': [1, 0],
  left: [0, 0.5],
  center: [0.5, 0.5],
  right: [1, 0.5],
  'bottom-left': [0, 1],
  bottom: [0.5, 1],
  'bottom-right': [1, 1],
};

/** Drawing (the instantiated scene of a marking) for `paintScene`. */
export interface SceneDrawing {
  readonly root: SceneNode;
  /** The specialization whose package the scene's `asset` images belong to (absent = no package images). */
  readonly specId?: string;
  /**
   * Drawing in screen pixels (the component's `screen`): `root` measures the `size` at the origin and is
   * anchored at `anchor` in the marking's `rect` (image pixels). In the server's image one design pixel
   * is one output pixel, at any zoom.
   */
  readonly screen?: {
    readonly anchor: ScreenAnchor;
    readonly rect: { x: number; y: number; width: number; height: number };
  };
  /**
   * Child of a slot with `clip` (v4): the parent's slot box, in image pixels (the space of
   * `root.transform`). Only what falls inside it shows up; the `screen` drawing ignores the clip.
   */
  readonly clip?: { x: number; y: number; width: number; height: number };
  /**
   * Rounded boxes that also cut the child (same space as `clip`; present only when some radius is
   * above 0): the drawing shows inside `clip` and inside every shape, whose radius is capped to half
   * the smaller side like a frame's `clip`. The `screen` drawing ignores them.
   */
  readonly clipShape?: readonly {
    readonly box: { x: number; y: number; width: number; height: number };
    readonly radius: CornerRadius;
  }[];
}

/** The drawing's matrix on the raster: the image's, or only the anchor's translation in a screen drawing. */
function drawingBase(drawing: SceneDrawing, view: SceneView): Matrix {
  const ox = view.originX ?? 0;
  const oy = view.originY ?? 0;
  const { screen, root } = drawing;
  if (screen === undefined) return [view.scaleX, 0, 0, view.scaleY, ox, oy];
  const [fx, fy] = ANCHOR_FRACTION[screen.anchor];
  return [
    1,
    0,
    0,
    1,
    ox +
      view.scaleX * screen.rect.x +
      fx * (view.scaleX * screen.rect.width - root.width),
    oy +
      view.scaleY * screen.rect.y +
      fy * (view.scaleY * screen.rect.height - root.height),
  ];
}

/** The decoded images of `specId`'s package, as the painters look them up. */
function imageLookup(
  images: PackageImages | undefined,
  specId: string | undefined,
): ImageLookup | undefined {
  if (images === undefined || specId === undefined) return undefined;
  return (asset) => images.get(specId, asset);
}

/**
 * The painters of one `paintScene`: one per specialization (each has its own package images) and per
 * scale (the container's density, and 1 for a screen drawing), not one per drawing.
 */
class PainterPool {
  private readonly pools = new Map<string, Map<number, Painter>>();

  constructor(
    private readonly raster: Raster,
    private readonly measure: TextMeasurer,
    private readonly view: SceneView,
    private readonly blending: boolean,
  ) {}

  get(specId: string | undefined, scale: number): Painter {
    const key = specId ?? '';
    const byScale = this.pools.get(key) ?? new Map<number, Painter>();
    this.pools.set(key, byScale);
    let painter = byScale.get(scale);
    if (painter === undefined) {
      const lookup = imageLookup(this.view.images, specId);
      painter = new Painter(
        this.raster,
        this.measure,
        scale,
        this.view.fonts,
        lookup,
        this.blending,
        this.view.photos === undefined
          ? undefined
          : (person, photo) => this.view.photos?.get(person, photo),
      );
      byScale.set(scale, painter);
    }
    return painter;
  }
}

/** Some node of the tree has a `blendMode` other than `normal`. */
function hasBlend(node: SceneNode): boolean {
  if (node.blendMode !== undefined && node.blendMode !== 'normal') return true;
  return (node.type === 'frame' || node.type === 'group') && node.children.some(hasBlend);
}

/**
 * Paints the scenes onto `raster`, in order (the last ones end up on top), only within
 * `view.clip`. A scene whose box does not touch the region is ignored.
 *
 * A node's `blendMode` mixes only with what the drawings of this call painted under it, never with the
 * raster (the container's image or background color). So when some drawing has a blend, they all go on a
 * transparent layer of the region and the layer is then composed source-over onto the raster; with no
 * blend they are painted straight onto the raster, as always.
 */
export function paintScene(
  raster: Raster,
  drawings: Iterable<SceneDrawing>,
  measure: TextMeasurer,
  view: SceneView,
): void {
  const list = [...drawings];
  if (!list.some((drawing) => hasBlend(drawing.root))) {
    paintDrawings(raster, list, measure, view, false);
    return;
  }
  const region = clampRect(view.clip, raster);
  if (region === null) return;
  const layer = createRaster(region.width, region.height);
  paintDrawings(
    layer,
    list,
    measure,
    {
      ...view,
      clip: { ...view.clip, x: view.clip.x - region.x, y: view.clip.y - region.y },
      originX: (view.originX ?? 0) - region.x,
      originY: (view.originY ?? 0) - region.y,
    },
    true,
  );
  for (let y = 0; y < layer.height; y++) {
    for (let x = 0; x < layer.width; x++) {
      const at = (y * layer.width + x) * 4;
      const alpha = layer.data[at + 3]!;
      if (alpha === 0) continue;
      const rgb: Rgb = [layer.data[at]!, layer.data[at + 1]!, layer.data[at + 2]!];
      blend(
        raster,
        ((y + region.y) * raster.width + x + region.x) * 4,
        { rgb, alpha: alpha / 255 },
        1,
      );
    }
  }
}

function paintDrawings(
  raster: Raster,
  drawings: readonly SceneDrawing[],
  measure: TextMeasurer,
  view: SceneView,
  blending: boolean,
): void {
  const scale = Math.sqrt(view.scaleX * view.scaleY);
  const pool = new PainterPool(raster, measure, view, blending);
  const clip = intersect(view.clip, {
    x: 0,
    y: 0,
    width: raster.width,
    height: raster.height,
  });
  for (const drawing of drawings) {
    const { root } = drawing;
    const base = drawingBase(drawing, view);
    const box = bounds(
      [
        { x: 0, y: 0 },
        { x: root.width, y: 0 },
        { x: root.width, y: root.height },
        { x: 0, y: root.height },
      ].map((p) => apply(multiply(base, nodeMatrix(root)), p)),
    );
    // Outside the region (touching counts: a box with no height may still have a stroke).
    if (
      box.x > clip.x + clip.width ||
      box.x + box.width < clip.x ||
      box.y > clip.y + clip.height ||
      box.y + box.height < clip.y
    ) {
      continue;
    }
    if (drawing.screen !== undefined) {
      pool.get(drawing.specId, 1).paint(root, base, 1, clip);
      continue;
    }
    // The density (the scene root's scale) goes into the painter's scale: the shadow and the minimum stroke
    // are measured in output pixels, not in component units.
    const [a, b, c, d] = root.transform;
    const rootScale = Math.sqrt(Math.abs(a * d - b * c));
    const drawer = pool.get(drawing.specId, scale * rootScale);
    const region = slotClip(drawing.clip, base, clip);
    const shapes = shapePolygons(drawing, base);
    if (shapes.length === 0) drawer.paint(root, base, 1, region);
    else drawer.paintThrough(root, base, region, shapes);
  }
}

/**
 * The rounded shapes that cut a slot child (`clipShape`), as polygons in raster pixels. Only the
 * shapes with a radius: without any, the rectangular clip already does the whole cut.
 */
function shapePolygons(drawing: SceneDrawing, base: Matrix): Polygon[] {
  const { clipShape, screen } = drawing;
  if (screen !== undefined || clipShape === undefined) return [];
  return clipShape
    .filter((s) => hasRadius(s.radius))
    .map(({ box, radius }) =>
      roundedRect(box.width, box.height, radius).map((p) =>
        apply(base, { x: p.x + box.x, y: p.y + box.y }),
      ),
    );
}

/** The painting region of a slot child with `clip`: the reduced window's, cut by the slot's box. */
function slotClip(
  slot: SceneDrawing['clip'],
  base: Matrix,
  region: PixelRect,
): PixelRect {
  if (slot === undefined) return region;
  const corners = [
    { x: slot.x, y: slot.y },
    { x: slot.x + slot.width, y: slot.y },
    { x: slot.x + slot.width, y: slot.y + slot.height },
    { x: slot.x, y: slot.y + slot.height },
  ].map((p) => apply(base, p));
  return intersect(region, bounds(corners));
}
