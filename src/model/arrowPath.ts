// The stroke geometry of an arrow (stage #4306, MV1): the curve through a route, the middle of a stroke, the
// head and marker shapes and the stroke trimmed behind them. Moved from the canvas (`src/canvas/arrowGeometry.ts`,
// which re-exports it) so the MCP drawings and the viewer draw an arrow exactly like the canvas. Pure functions
// (no DOM or Konva): reusable by the MCP server.
import { roundedPath } from './arrowAvoid';
import type { ArrowLook } from './arrowLook';
import type { ArrowPoint, ArrowSide } from './types';

type Point = ArrowPoint;

/** Samples per section of a curve (even, so the middle falls on a sample). */
const CURVE_SAMPLES = 16;
/** The tangent at a through point is this fraction of the chord between neighbors (Catmull-Rom). */
const TANGENT_FACTOR = 0.5;

function normalOf(side: ArrowSide): Point {
  switch (side) {
    case 'top':
      return { x: 0, y: -1 };
    case 'bottom':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
    case 'right':
      return { x: 1, y: 0 };
  }
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The curve through the route points: cubic Hermite per section (like Konva's smoothing, with
 * Catmull-Rom tangents at the through points). At the ends the tangent leaves perpendicular to the
 * marking's side, so even an arrow with no through points makes an S between the sides.
 */
export function curvePath(
  points: readonly Point[],
  fromSide: ArrowSide,
  toSide: ArrowSide,
  rounding = 0,
): { readonly path: Point[]; readonly mids: Point[] } {
  const n = points.length;
  const path: Point[] = [];
  const mids: Point[] = [];
  // A route around the screens (`rounding` > 0, in the unit of `points`): its orthogonal corners rounded, not the
  // smooth curve through them, so the stroke stays beside the screens it goes around.
  if (rounding > 0 && n >= 2) {
    const mid = (a: Point, b: Point): Point => ({
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    });
    return {
      path: roundedPath(points, rounding),
      mids: points.slice(1).map((pt, i) => mid(points[i] as Point, pt)),
    };
  }
  const first = points[0];
  if (!first || n < 2) return { path: first ? [first] : [], mids };
  const tangent = (i: number): Point => {
    const at = points[i] as Point;
    if (i === 0) {
      const d = dist(at, points[1] as Point);
      const u = normalOf(fromSide);
      return { x: u.x * d, y: u.y * d };
    }
    if (i === n - 1) {
      const d = dist(at, points[n - 2] as Point);
      const u = normalOf(toSide);
      return { x: -u.x * d, y: -u.y * d };
    }
    const prev = points[i - 1] as Point;
    const next = points[i + 1] as Point;
    return {
      x: (next.x - prev.x) * TANGENT_FACTOR,
      y: (next.y - prev.y) * TANGENT_FACTOR,
    };
  };
  path.push(first);
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i] as Point;
    const p3 = points[i + 1] as Point;
    const t0 = tangent(i);
    const t1 = tangent(i + 1);
    const p1 = { x: p0.x + t0.x / 3, y: p0.y + t0.y / 3 };
    const p2 = { x: p3.x - t1.x / 3, y: p3.y - t1.y / 3 };
    const at = (t: number): Point => {
      const u = 1 - t;
      const a = u * u * u;
      const b = 3 * u * u * t;
      const c = 3 * u * t * t;
      const d = t * t * t;
      return {
        x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
        y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
      };
    };
    for (let k = 1; k <= CURVE_SAMPLES; k++) path.push(at(k / CURVE_SAMPLES));
    mids.push(at(0.5));
  }
  return { path, mids };
}

/** The point halfway along the polyline's length. */
export function pathMidpoint(path: readonly Point[]): Point {
  const first = path[0];
  if (!first) return { x: 0, y: 0 };
  let total = 0;
  for (let i = 1; i < path.length; i++)
    total += dist(path[i - 1] as Point, path[i] as Point);
  if (total === 0) return first;
  let left = total / 2;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    const length = dist(a, b);
    if (left <= length && length > 0) {
      const t = left / length;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    left -= length;
  }
  return path[path.length - 1] as Point;
}

/** Direction (unit vector) the arrow head points: second-to-last to last distinct stroke point. */
export function headDirection(path: readonly Point[]): Point {
  const last = path[path.length - 1];
  if (!last) return { x: 1, y: 0 };
  for (let i = path.length - 2; i >= 0; i--) {
    const prev = path[i] as Point;
    const d = dist(prev, last);
    if (d > 1e-6) return { x: (last.x - prev.x) / d, y: (last.y - prev.y) / d };
  }
  return { x: 1, y: 0 };
}

/**
 * The stroke without the last `length` of length (the head covers that stretch): the stroke does not
 * poke out of the head at the sides. Shorter than `length`, the first point remains.
 */
export function trimPathEnd(path: readonly Point[], length: number): Point[] {
  const out = [...path];
  let left = length;
  while (out.length > 1) {
    const last = out[out.length - 1] as Point;
    const prev = out[out.length - 2] as Point;
    const d = dist(prev, last);
    if (d > left) {
      const t = (d - left) / d;
      out[out.length - 1] = {
        x: prev.x + (last.x - prev.x) * t,
        y: prev.y + (last.y - prev.y) * t,
      };
      return out;
    }
    left -= d;
    out.pop();
  }
  return out;
}

/** Width of the head (side to side) as a fraction of its length. */
export const HEAD_WIDTH_RATIO = 0.9;

/**
 * The arrow head: a triangle with its tip at `tip`, pointing in direction `dir` (unit vector), of
 * length `length`. Flat list of points for Konva.
 */
export function headPoints(tip: Point, dir: Point, length: number): number[] {
  const bx = tip.x - dir.x * length;
  const by = tip.y - dir.y * length;
  const half = (length * HEAD_WIDTH_RATIO) / 2;
  return [
    tip.x,
    tip.y,
    bx - dir.y * half,
    by + dir.x * half,
    bx + dir.y * half,
    by - dir.x * half,
  ];
}

/** Markers painted as a closed outline only (the line is trimmed behind them). */
export function isHollowMarker(marker: ArrowLook['end']): boolean {
  return marker === 'hollow-triangle' || marker === 'hollow-diamond';
}

/** Flat points of a marker whose tip is `tip` and that points along `dir` (`[x, y, radius]` for a dot). */
export function markerPoints(
  marker: ArrowLook['end'],
  tip: Point,
  dir: Point,
  length: number,
): number[] {
  if (marker === 'dot') {
    const radius = length / 2;
    return [tip.x - dir.x * radius, tip.y - dir.y * radius, radius];
  }
  const tri = headPoints(tip, dir, length);
  if (marker === 'arrow' || marker === 'hollow-triangle') return tri;
  if (marker === 'open-arrow') {
    // The two arms and the apex: `[arm, tip, arm]`, an open V.
    return [
      tri[2] as number,
      tri[3] as number,
      tip.x,
      tip.y,
      tri[4] as number,
      tri[5] as number,
    ];
  }
  // A diamond of `length` along the line: tip, side, back, side.
  const cx = tip.x - (dir.x * length) / 2;
  const cy = tip.y - (dir.y * length) / 2;
  const half = (length * HEAD_WIDTH_RATIO) / 2;
  return [
    tip.x,
    tip.y,
    cx - dir.y * half,
    cy + dir.x * half,
    tip.x - dir.x * length,
    tip.y - dir.y * length,
    cx + dir.y * half,
    cy - dir.x * half,
  ];
}

/** The direction the start marker points along: out of the first point, against the first segment. */
export function startDirection(path: readonly Point[]): Point {
  return headDirection([...path].reverse());
}

/** Fraction of the head length that the stroke leaves out (the head covers it). */
export const HEAD_OVERLAP = 0.9;

/** How much of the stroke's end the end drawing covers: the head's overlap, the dot's radius, nothing. */
function coveredEnd(end: ArrowLook['end'], length: number): number {
  if (length <= 0 || end === 'none' || end === 'open-arrow') return 0;
  if (end === 'dot') return length / 2;
  return end === 'arrow' ? length * HEAD_OVERLAP : length;
}

/** The path without the stretch each end's marker covers (the start one too). */
export function pathBehindMarkers(
  path: readonly Point[],
  look: ArrowLook,
  length: number,
): Point[] {
  const end = coveredEnd(look.end, length);
  const start = coveredEnd(look.start, length);
  let out: Point[] = end > 0 ? trimPathEnd(path, end) : [...path];
  if (start > 0) out = trimPathEnd(out.reverse(), start).reverse();
  return out;
}
