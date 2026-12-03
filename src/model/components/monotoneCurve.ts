/**
 * Component engine: the smooth curve of the `polyline` node (`curve: "smooth"`, decision 12 of #3436).
 * Pure: mapped points go in, path data comes out.
 *
 * It is the monotone cubic in x of Fritsch–Carlson, as d3's `curveMonotoneX`: a cubic Bezier per
 * segment that passes through every point and never overshoots between two of them (a peak or a flat
 * stretch stays a peak or a flat stretch). A segment whose x does not increase is drawn straight, and
 * the points on each side of it are the ends of their own curve.
 */

export interface CurvePoint {
  readonly x: number;
  readonly y: number;
}

/** A coordinate as path text: at most 4 decimals, no `-0` (as `polyline.ts`). */
function fmt(n: number): string {
  return String(Math.round(n * 1e4) / 1e4 + 0);
}

const sign = (n: number): number => (n < 0 ? -1 : 1);

/** The maximal stretches whose x strictly increases; the cut between two stretches is a straight segment. */
function increasingStretches(run: readonly CurvePoint[]): CurvePoint[][] {
  const stretches: CurvePoint[][] = [];
  let current: CurvePoint[] = [];
  for (const point of run) {
    const last = current[current.length - 1];
    if (last !== undefined && point.x <= last.x) {
      stretches.push(current);
      current = [];
    }
    current.push(point);
  }
  if (current.length > 0) stretches.push(current);
  return stretches;
}

/** The tangent at an end of a stretch, from the neighbor's tangent `t` and the end segment's secant. */
function endTangent(secant: number, t: number): number {
  return (3 * secant - t) / 2;
}

/** The tangent at an inner point: zero where the neighbors' secants disagree, else the capped mean (Fritsch–Carlson). */
function innerTangent(s0: number, s1: number, h0: number, h1: number): number {
  const p = (s0 * h1 + s1 * h0) / (h0 + h1);
  return (
    (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0
  );
}

/** The tangents (dy/dx) of a stretch of at least 3 points. */
function tangents(stretch: readonly CurvePoint[]): number[] {
  const n = stretch.length;
  const h: number[] = [];
  const s: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = stretch[i] as CurvePoint;
    const b = stretch[i + 1] as CurvePoint;
    h.push(b.x - a.x);
    s.push((b.y - a.y) / (b.x - a.x));
  }
  const t: number[] = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++)
    t[i] = innerTangent(
      s[i - 1] as number,
      s[i] as number,
      h[i - 1] as number,
      h[i] as number,
    );
  t[0] = endTangent(s[0] as number, t[1] as number);
  t[n - 1] = endTangent(s[n - 2] as number, t[n - 2] as number);
  return t;
}

/** `C c1 c2 end` of the segment from `a` to `b` with tangents `ta` and `tb`. */
function cubic(
  a: CurvePoint,
  b: CurvePoint,
  ta: number,
  tb: number,
  flip: (x: number) => number,
): string {
  const dx = (b.x - a.x) / 3;
  const pairs = [
    [a.x + dx, a.y + dx * ta],
    [b.x - dx, b.y - dx * tb],
    [b.x, b.y],
  ];
  return `C${pairs.map(([x, y]) => `${fmt(flip(x as number))} ${fmt(y as number)}`).join(' ')}`;
}

/** The segments of one increasing stretch: a straight one for two points, cubics for more. */
function stretchSegments(
  stretch: readonly CurvePoint[],
  flip: (x: number) => number,
): string[] {
  if (stretch.length === 2) {
    const b = stretch[1] as CurvePoint;
    return [`L${fmt(flip(b.x))} ${fmt(b.y)}`];
  }
  const t = tangents(stretch);
  return stretch
    .slice(1)
    .map((b, i) =>
      cubic(stretch[i] as CurvePoint, b, t[i] as number, t[i + 1] as number, flip),
    );
}

/**
 * `M x y C … C …` through the points (the first one starts the path). `flip` maps each x to its
 * final place (a mirrored drawing flips the whole curve, controls included); the curve itself is
 * always computed on the points as given, with x increasing from the first to the last.
 */
export function monotonePath(
  run: readonly CurvePoint[],
  flip: (x: number) => number = (x) => x,
): string {
  const parts: string[] = [];
  increasingStretches(run).forEach((stretch, i) => {
    const first = stretch[0] as CurvePoint;
    parts.push(`${i === 0 ? 'M' : 'L'}${fmt(flip(first.x))} ${fmt(first.y)}`);
    if (stretch.length > 1) parts.push(...stretchSegments(stretch, flip));
  });
  return parts.join(' ');
}
