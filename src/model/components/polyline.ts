/**
 * Component engine: the geometry of the `polyline` node (`formatVersion` 4, decisions 10 and 11 of
 * #3436). Pure: the rows' points (already read per row by the engine) go in; the path data of the
 * line and of the area, in the node's local box, comes out.
 *
 * - The points follow the table's order. A row with no number in `x` or `y` is a **gap**
 *   (`undefined`): the line and the area break there and go on from the next valid point.
 * - Mapping: `px = (x − xMin) / (xMax − xMin) × width` and
 *   `py = height − (y − yMin) / (yMax − yMin) × height` (larger values go up). A bound that is not
 *   given is the minimum or maximum of the valid points; when a min equals its max, every point sits
 *   in the middle of that axis; a min above its max flips the axis. Nothing is clamped.
 * - `curve: "smooth"` joins the points of a run with the monotone cubic (`monotoneCurve.ts`), and the
 *   area follows the same curve.
 * - A run with a single valid point draws nothing, and neither does a table with fewer than 2 valid
 *   points.
 * - The **area** closes each run down to the bottom edge of the box (`py = height`); the **line**
 *   keeps every run as a subpath.
 */

import type { Expr, FieldRow, FieldValue, FieldValues } from './componentFormat';
import {
  columnsOf,
  evaluate,
  fillRowScope,
  readPath,
  referencedFields,
  rowsOf,
  toNumber,
  type EvalContext,
} from './expressions';
import { monotonePath } from './monotoneCurve';

export interface PolylinePoint {
  readonly x: number;
  readonly y: number;
}

/** The bounds of the range; the one that is absent is taken from the valid points. */
export interface PolylineBounds {
  readonly xMin?: number;
  readonly xMax?: number;
  readonly yMin?: number;
  readonly yMax?: number;
}

export interface PolylineOptions {
  /** Flips the drawing horizontally inside the box (`mirror` in an `rtl` direction). */
  readonly mirror?: boolean;
  /** `linear` (default): straight segments; `smooth`: the monotone curve of `monotoneCurve.ts`. */
  readonly curve?: 'linear' | 'smooth';
}

/** The path data of the line and of the area; empty text when there is nothing to draw. */
export interface PolylineGeometry {
  readonly line: string;
  readonly area: string;
}

interface Range {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

/** A coordinate as path text: at most 4 decimals, no `-0`. */
function fmt(n: number): string {
  return String(Math.round(n * 1e4) / 1e4 + 0);
}

/** The points between two gaps. */
function runsOf(points: readonly (PolylinePoint | undefined)[]): PolylinePoint[][] {
  const runs: PolylinePoint[][] = [];
  let current: PolylinePoint[] = [];
  for (const point of points) {
    if (point === undefined) {
      if (current.length > 0) runs.push(current);
      current = [];
    } else {
      current.push(point);
    }
  }
  if (current.length > 0) runs.push(current);
  return runs;
}

/** The extremes of the valid points; an axis with no valid point stays `Infinity`/`-Infinity`. */
function extremesOf(runs: readonly (readonly PolylinePoint[])[]): Range {
  const seen = { xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity };
  for (const run of runs)
    for (const { x, y } of run) {
      seen.xMin = Math.min(seen.xMin, x);
      seen.xMax = Math.max(seen.xMax, x);
      seen.yMin = Math.min(seen.yMin, y);
      seen.yMax = Math.max(seen.yMax, y);
    }
  return seen;
}

/** The range: each bound pinned by `bounds`, or the minimum or maximum of every valid point. */
function rangeOf(runs: readonly PolylinePoint[][], bounds: PolylineBounds): Range {
  const seen = extremesOf(runs);
  return {
    xMin: bounds.xMin ?? seen.xMin,
    xMax: bounds.xMax ?? seen.xMax,
    yMin: bounds.yMin ?? seen.yMin,
    yMax: bounds.yMax ?? seen.yMax,
  };
}

/**
 * The data range of several lists of points (the series of one `repeat`): the minimum and maximum of every valid
 * point of every list, the rule `polylineGeometry` applies to one list. `undefined` when no list has a valid point.
 */
export function dataRangeOf(
  lists: readonly (readonly (PolylinePoint | undefined)[])[],
): Required<PolylineBounds> | undefined {
  const valid = lists.map((list) =>
    list.filter((point): point is PolylinePoint => point !== undefined),
  );
  if (valid.every((list) => list.length === 0)) return undefined;
  return extremesOf(valid);
}

/** The columns of a `polyline`'s table: the keys of its rows, and the names `x` and `y` cite that are no type field. */
function columnsOfLine(
  node: PolylineSource,
  rows: readonly FieldRow[],
  values: FieldValues,
): string[] {
  const columns = new Set(columnsOf(rows));
  if (rows.length > 0)
    for (const key of referencedFields([node.x, node.y]))
      if (!(key in values)) columns.add(key);
  return [...columns];
}

/** What reads a polyline's points: the table's field and the numbers per row. */
export interface PolylineSource {
  readonly field: string;
  readonly x?: Expr<number>;
  readonly y: Expr<number>;
}

/**
 * The points of a polyline for the given values, one per row of its `field`; a row with no number in `x` or `y` is a
 * gap (`undefined`). Without `x`, the point's `x` is the row's index. A row's columns shadow a type field of the same
 * name and `$index` is the row's position. `context` carries what the expressions' colors and fonts resolve with.
 */
export function polylinePointsOf(
  node: PolylineSource,
  values: FieldValues,
  context?: EvalContext,
): (PolylinePoint | undefined)[] {
  const rows = rowsOf(readPath(values, node.field));
  const columns = columnsOfLine(node, rows, values);
  const read = (expr: Expr<number>, scope: FieldValues): number | undefined =>
    toNumber(evaluate<unknown>(expr as Expr<unknown>, scope, undefined, context));
  const base: Record<string, FieldValue> = { ...values };
  return rows.map((row, i) => {
    const scope = fillRowScope(base, row, i, columns);
    const x = node.x === undefined ? i : read(node.x, scope);
    const y = read(node.y, scope);
    return x === undefined || y === undefined ? undefined : { x, y };
  });
}

/** Where `value` falls between `min` and `max` (0 at `min`, 1 at `max`); the middle when they are equal. */
function fraction(value: number, min: number, max: number): number {
  return max === min ? 0.5 : (value - min) / (max - min);
}

function mapRun(
  run: readonly PolylinePoint[],
  range: Range,
  width: number,
  height: number,
): PolylinePoint[] {
  return run.map((point) => ({
    x: fraction(point.x, range.xMin, range.xMax) * width,
    y: height - fraction(point.y, range.yMin, range.yMax) * height,
  }));
}

/** Where an x ends up: flipped inside the box when the drawing is mirrored. */
type Flip = (x: number) => number;

const at = (point: PolylinePoint, flip: Flip): string =>
  `${fmt(flip(point.x))} ${fmt(point.y)}`;

/** A mapped point that overflowed (a pinned range of 1e-320, a value of 1e308) is a gap: the run splits there. */
function finiteRuns(run: readonly PolylinePoint[]): PolylinePoint[][] {
  return runsOf(
    run.map((point) =>
      Number.isFinite(point.x) && Number.isFinite(point.y) ? point : undefined,
    ),
  );
}

/** `M x y L x y …` through the mapped points, or the monotone curve through them. */
function linePath(
  run: readonly PolylinePoint[],
  flip: Flip,
  curve: 'linear' | 'smooth',
): string {
  if (curve === 'smooth') return monotonePath(run, flip);
  return run.map((point, i) => `${i === 0 ? 'M' : 'L'}${at(point, flip)}`).join(' ');
}

/** The run closed down to the bottom edge of the box. */
function areaPath(
  run: readonly PolylinePoint[],
  height: number,
  flip: Flip,
  curve: 'linear' | 'smooth',
): string {
  const first = run[0] as PolylinePoint;
  const last = run[run.length - 1] as PolylinePoint;
  const down = (point: PolylinePoint): string => at({ x: point.x, y: height }, flip);
  return `${linePath(run, flip, curve)} L${down(last)} L${down(first)} Z`;
}

/**
 * The line and the area of the points (`undefined` is a gap), mapped to a `width` × `height` box.
 * Runs of one point and tables with fewer than 2 valid points draw nothing (empty text).
 */
export function polylineGeometry(
  points: readonly (PolylinePoint | undefined)[],
  bounds: PolylineBounds,
  width: number,
  height: number,
  options: PolylineOptions = {},
): PolylineGeometry {
  const runs = runsOf(points);
  if (runs.length === 0) return { line: '', area: '' };
  const range = rangeOf(runs, bounds);
  const mapped = runs
    .flatMap((run) => finiteRuns(mapRun(run, range, width, height)))
    .filter((run) => run.length >= 2);
  const flip: Flip = options.mirror === true ? (x) => width - x : (x) => x;
  const curve = options.curve ?? 'linear';
  return {
    line: mapped.map((run) => linePath(run, flip, curve)).join(' '),
    area: mapped.map((run) => areaPath(run, height, flip, curve)).join(' '),
  };
}
