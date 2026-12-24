// Arrow geometry on the canvas (v13, ME4): the drawn polyline/curve, the stroke hit-test, the
// handles of the selected arrow and a marking's link handle. Pure functions (no DOM or Konva),
// tested in `tests/canvas/arrowGeometry.test.ts`. Everything in canvas units; touch distances
// come in screen px and are divided by the zoom.
import {
  DEFAULT_ARROW_LOOK,
  curvePath,
  headDirection,
  markerPoints,
  pathBehindMarkers,
  pathMidpoint,
  startDirection,
  arrowLook,
  arrowRoute,
  fromCanvasPoint,
  routeRounding,
  arrowObstacleKey,
  obstacleKeyHolds,
  type ObstacleKey,
  projectIndex,
  type Arrow,
  type ArrowEnd,
  type ArrowLook,
  type ArrowPoint,
  type ArrowRoute,
  type ArrowSide,
  type Marking,
  type MarkingVisibility,
  type Placement,
  type Project,
  type ProjectContainer,
  type Rect,
} from '../model';
import type { Point } from './viewport';

// The stroke geometry lives in the model (`src/model/arrowPath.ts`), shared with the MCP drawings and the viewer;
// the canvas keeps importing it from here.
export {
  curvePath,
  headDirection,
  headPoints,
  isHollowMarker,
  markerPoints,
  pathBehindMarkers,
  pathMidpoint,
  startDirection,
  trimPathEnd,
} from '../model';

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Distance (screen px) from the stroke at which a touch still catches the arrow. */
export const ARROW_HIT_TOLERANCE = 7;
/** Touch radius (screen px) of the selected arrow's handles and the link handle. */
export const ARROW_HANDLE_HIT_RADIUS = 10;
/** A section too short (screen px) gets no middle handle: it would fall on its neighbors. */
export const ARROW_MID_HANDLE_MIN = 3 * ARROW_HANDLE_HIT_RADIUS;
/** Distance (screen px) from the link handle to the marking's right edge. */
export const LINK_HANDLE_OFFSET = 14;

/** The arrow ready to draw and touch. */
export interface ArrowShape {
  readonly arrow: Arrow;
  /** Anchors and through points (canvas), with the effective sides. */
  readonly route: ArrowRoute;
  /**
   * The stroke: the route points in `straight` and `elbow`; in `curve`, the sampled curve (the
   * same drawing and the same touch target).
   */
  readonly path: readonly Point[];
  /** The middle of the stroke of each route section (one fewer than `route.points`). */
  readonly mids: readonly Point[];
  /** The middle of the stroke by length: where the label goes. */
  readonly label: Point;
  /** Stroke box (without the thickness or the head). */
  readonly bounds: Rect;
  /** How the arrow is drawn: the type of an end can declare a dashed body and a dot or no head (`arrowLook`). */
  readonly look: ArrowLook;
}

// ---------------------------------------------------------------------------
// Stroke

function boundsOf(path: readonly Point[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of path) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return Number.isFinite(x0)
    ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    : { x: 0, y: 0, width: 0, height: 0 };
}

/** Builds the arrow drawing from the route (`arrowRoute`). */
export function shapeOf(
  arrow: Arrow,
  route: ArrowRoute,
  look: ArrowLook = DEFAULT_ARROW_LOOK,
): ArrowShape {
  const points = route.points;
  let path: readonly Point[] = points;
  let mids: readonly Point[];
  if (arrow.style === 'curve') {
    const curve = curvePath(points, route.fromSide, route.toSide, routeRounding(route));
    path = curve.path;
    mids = curve.mids;
  } else {
    mids = points.slice(1).map((p, i) => {
      const a = points[i] as Point;
      return { x: (a.x + p.x) / 2, y: (a.y + p.y) / 2 };
    });
  }
  return {
    arrow,
    route,
    path,
    mids,
    label: pathMidpoint(path),
    bounds: boundsOf(path),
    look,
  };
}

// ---------------------------------------------------------------------------
// From the project to the drawn arrows

interface ShapeEntry {
  readonly from: Marking;
  readonly to: Marking;
  readonly fromContainer: ProjectContainer | undefined;
  readonly toContainer: ProjectContainer | undefined;
  readonly look: ArrowLook;
  /** The page's container rectangles the automatic route read (`arrowObstacleKey`). */
  readonly obstacles: ObstacleKey | undefined;
  readonly shape: ArrowShape | null;
}

const shapeCache = new WeakMap<Arrow, ShapeEntry>();

/**
 * The arrow's drawing in the project, `null` if an end does not exist. Cached per arrow: the same
 * object while the arrow, its two markings and their containers are the same, so a gesture that
 * moves a marking redoes only the arrows attached to it.
 */
export function arrowShape(project: Project, arrow: Arrow): ArrowShape | null {
  const index = projectIndex(project);
  const from = index.markings.get(arrow.from);
  const to = index.markings.get(arrow.to);
  if (!from || !to) return null;
  const fromContainer =
    from.containerId === null ? undefined : index.containers.get(from.containerId);
  const toContainer =
    to.containerId === null ? undefined : index.containers.get(to.containerId);
  // The look is interned (one object per look): the shape is kept while it is the same.
  const look = arrowLook(project, arrow);
  const cached = shapeCache.get(arrow);
  if (
    cached &&
    cached.from === from &&
    cached.to === to &&
    cached.fromContainer === fromContainer &&
    cached.toContainer === toContainer &&
    cached.look === look &&
    obstacleKeyHolds(cached.obstacles, project, arrow)
  ) {
    return cached.shape;
  }
  const route = arrowRoute(project, arrow);
  const shape = route ? shapeOf(arrow, route, look) : null;
  const obstacles = route ? arrowObstacleKey(project, arrow, route) : undefined;
  shapeCache.set(arrow, { from, to, fromContainer, toContainer, look, obstacles, shape });
  return shape;
}

const NO_SHAPES: readonly ArrowShape[] = [];
let lastVisible: {
  readonly project: Project;
  readonly visibility: ReadonlyMap<string, MarkingVisibility>;
  readonly result: readonly ArrowShape[];
} | null = null;

function sameShapes(a: readonly ArrowShape[], b: readonly ArrowShape[]): boolean {
  return a.length === b.length && a.every((shape, i) => shape === b[i]);
}

/**
 * The arrows that show: both ends exist and none is hidden by the display mode
 * (`visibility`; no entry, visible). In project order (the last one is on top). Cached by the
 * project and the visibility, and the same array while the drawn arrows are the same:
 * pan and zoom do not come through here, and editing what is not an arrow does not redraw the arrows.
 */
export function visibleArrowShapes(
  project: Project | null,
  visibility: ReadonlyMap<string, MarkingVisibility>,
): readonly ArrowShape[] {
  if (!project || project.arrows.length === 0) return NO_SHAPES;
  if (lastVisible?.project === project && lastVisible.visibility === visibility) {
    return lastVisible.result;
  }
  const shapes: ArrowShape[] = [];
  for (const arrow of project.arrows) {
    if (
      visibility.get(arrow.from) === 'hidden' ||
      visibility.get(arrow.to) === 'hidden'
    ) {
      continue;
    }
    const shape = arrowShape(project, arrow);
    if (shape) shapes.push(shape);
  }
  const previous = lastVisible?.result ?? NO_SHAPES;
  const result = sameShapes(previous, shapes) ? previous : shapes;
  lastVisible = { project, visibility, result };
  return result;
}

const recolored = new WeakMap<ArrowShape, ArrowShape>();

/**
 * `shapes` with the looks of `view`, the project as the person sees it: a token color follows their drawing
 * mode. The routes stay; a shape whose look is the same is the same object, and so is the array.
 */
export function withViewLooks(
  shapes: readonly ArrowShape[],
  view: Project | null,
): readonly ArrowShape[] {
  if (!view) return shapes;
  const seen = shapes.map((shape) => {
    const look = arrowLook(view, shape.arrow);
    if (look === shape.look) return shape;
    const kept = recolored.get(shape);
    if (kept?.look === look) return kept;
    const next = { ...shape, look };
    recolored.set(shape, next);
    return next;
  });
  return sameShapes(shapes, seen) ? shapes : seen;
}

const lengthCache = new WeakMap<ArrowShape, number>();

/**
 * The stroke length (sum of the `path` sections, canvas units), cached per
 * `ArrowShape`: pan and zoom do not recompute it (the on-screen length is it × the zoom).
 */
export function arrowPathLength(shape: ArrowShape): number {
  const cached = lengthCache.get(shape);
  if (cached !== undefined) return cached;
  let total = 0;
  for (let i = 1; i < shape.path.length; i++) {
    total += dist(shape.path[i - 1] as Point, shape.path[i] as Point);
  }
  lengthCache.set(shape, total);
  return total;
}

// ---------------------------------------------------------------------------
// Touch

/** Distance from point `p` to segment `a`–`b`. */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** Distance from the point to the stroke (the smallest among the segments). */
export function distanceToPath(p: Point, path: readonly Point[]): number {
  const only = path[0];
  if (!only) return Infinity;
  if (path.length === 1) return dist(p, only);
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    best = Math.min(best, distanceToSegment(p, path[i - 1] as Point, path[i] as Point));
  }
  return best;
}

/**
 * Arrows under point `c` (canvas): those whose stroke is within `tolerance` screen px, the closest
 * first; on a tie, the top one (the last in the array).
 */
export function arrowsAt(
  shapes: readonly ArrowShape[],
  c: Point,
  zoom: number,
  tolerance = ARROW_HIT_TOLERANCE,
): ArrowShape[] {
  const reach = tolerance / zoom;
  const hits: {
    readonly shape: ArrowShape;
    readonly distance: number;
    readonly order: number;
  }[] = [];
  shapes.forEach((shape, order) => {
    const b = shape.bounds;
    if (
      c.x < b.x - reach ||
      c.x > b.x + b.width + reach ||
      c.y < b.y - reach ||
      c.y > b.y + b.height + reach
    ) {
      return;
    }
    const distance = distanceToPath(c, shape.path);
    if (distance <= reach) hits.push({ shape, distance, order });
  });
  hits.sort((x, y) => x.distance - y.distance || y.order - x.order);
  return hits.map((hit) => hit.shape);
}

// ---------------------------------------------------------------------------
// Handles

/**
 * A handle of the selected arrow: the end (`end`, drag to another marking or another side), a
 * through point (`point`, `index` in `arrow.points`: move; double click removes), the middle of
 * a section (`mid`, `index` = where the new point enters `arrow.points`: dragging creates it) or, only
 * in `elbow`, a middle segment (`segment`, `index` = the lane in `arrow.points` and `route.lanes`;
 * `axis` = the coordinate it fixes: dragging moves it in parallel, and double click returns to the
 * default route). `elbow` has no `point` or `mid`: `points` there are the segments.
 */
export type ArrowHandle =
  | { readonly kind: 'end'; readonly end: ArrowEnd; readonly at: Point }
  | { readonly kind: 'point'; readonly index: number; readonly at: Point }
  | { readonly kind: 'mid'; readonly index: number; readonly at: Point }
  | {
      readonly kind: 'segment';
      readonly index: number;
      readonly axis: 'x' | 'y';
      readonly at: Point;
    };

/**
 * The arrow's handles, in touch priority order: the two ends, the through points, the
 * middles of the sections (only those `ARROW_MID_HANDLE_MIN` screen px or longer). In `elbow`, the
 * ends and the middle of each middle segment (with the same minimum length).
 */
export function arrowHandles(shape: ArrowShape, zoom: number): ArrowHandle[] {
  const points = shape.route.points;
  const handles: ArrowHandle[] = [];
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return handles;
  handles.push(
    { kind: 'end', end: 'from', at: first },
    { kind: 'end', end: 'to', at: last },
  );
  if (shape.arrow.style === 'elbow') {
    shape.route.lanes.forEach((lane, index) => {
      const a = points[index + 1] as Point;
      const b = points[index + 2] as Point;
      if (dist(a, b) * zoom >= ARROW_MID_HANDLE_MIN) {
        handles.push({
          kind: 'segment',
          index,
          axis: lane.axis,
          at: shape.mids[index + 1] as Point,
        });
      }
    });
    return handles;
  }
  for (let i = 1; i < points.length - 1; i++) {
    handles.push({ kind: 'point', index: i - 1, at: points[i] as Point });
  }
  shape.mids.forEach((at, i) => {
    const a = points[i] as Point;
    const b = points[i + 1] as Point;
    if (dist(a, b) * zoom >= ARROW_MID_HANDLE_MIN)
      handles.push({ kind: 'mid', index: i, at });
  });
  return handles;
}

/**
 * The middle-segment handle of an `elbow` arrow under `c`: the whole segment catches the touch (not
 * only the middle handle), the closest first; a zero-length segment does not catch it.
 */
function segmentHandleAt(
  shape: ArrowShape,
  c: Point,
  zoom: number,
  tolerance: number,
): ArrowHandle | null {
  const points = shape.route.points;
  const reach = tolerance / zoom;
  let best: ArrowHandle | null = null;
  let bestDistance = Infinity;
  shape.route.lanes.forEach((lane, index) => {
    const a = points[index + 1] as Point;
    const b = points[index + 2] as Point;
    if (a.x === b.x && a.y === b.y) return;
    const distance = distanceToSegment(c, a, b);
    if (distance <= reach && distance < bestDistance) {
      best = {
        kind: 'segment',
        index,
        axis: lane.axis,
        at: shape.mids[index + 1] as Point,
      };
      bestDistance = distance;
    }
  });
  return best;
}

/**
 * The through points of an `elbow` arrow with one lane per middle segment, for the gesture that
 * moves a segment: the stored ones, if they match the route (`arrow.points`), or the middle of each
 * segment of the default route, in the points' space (`placement`), rounded to the pixel.
 */
export function elbowLanePoints(shape: ArrowShape, placement: Placement): ArrowPoint[] {
  const { arrow, route } = shape;
  if (arrow.points.length === route.lanes.length) return [...arrow.points];
  return route.lanes.map((_, index) => {
    const at = fromCanvasPoint(placement, shape.mids[index + 1] as Point);
    return { x: Math.round(at.x), y: Math.round(at.y) };
  });
}

/**
 * The through points a `point` or `mid` gesture starts from, in the points' space (`placement`): the stored ones or,
 * on a route around the screens the person has not touched, the drawn bends, so the stored route is what they saw
 * plus their change.
 */
export function routePointsBase(shape: ArrowShape, placement: Placement): ArrowPoint[] {
  const { arrow, route } = shape;
  if (arrow.points.length > 0 || !route.detour) return [...arrow.points];
  return route.points.slice(1, -1).map((bend) => {
    const at = fromCanvasPoint(placement, bend);
    return { x: Math.round(at.x), y: Math.round(at.y) };
  });
}

/** The handle under `c`: the first in priority order, and among those of the same kind the closest. */
export function arrowHandleAt(
  shape: ArrowShape,
  c: Point,
  zoom: number,
  radius = ARROW_HANDLE_HIT_RADIUS,
  segmentTolerance = ARROW_HIT_TOLERANCE,
): ArrowHandle | null {
  const reach = radius / zoom;
  let best: ArrowHandle | null = null;
  let bestDistance = Infinity;
  for (const handle of arrowHandles(shape, zoom)) {
    if (best && best.kind !== handle.kind) break;
    const distance = dist(c, handle.at);
    if (distance <= reach && distance < bestDistance) {
      best = handle;
      bestDistance = distance;
    }
  }
  if (!best && shape.arrow.style === 'elbow')
    return segmentHandleAt(shape, c, zoom, segmentTolerance);
  return best;
}

/**
 * The through point (bend) under `c`, the closest within reach, ignoring the priority of the ends: for a
 * double click, a bend that sits at the tip must win over the tip handle, or it could never be removed.
 */
export function arrowBendAt(
  shape: ArrowShape,
  c: Point,
  zoom: number,
  radius = ARROW_HANDLE_HIT_RADIUS,
): ArrowHandle | null {
  const reach = radius / zoom;
  let best: ArrowHandle | null = null;
  let bestDistance = Infinity;
  for (const handle of arrowHandles(shape, zoom)) {
    if (handle.kind !== 'point') continue;
    const distance = dist(c, handle.at);
    if (distance <= reach && distance < bestDistance) {
      best = handle;
      bestDistance = distance;
    }
  }
  return best;
}

/** Center of the marking's link handle (canvas): outside the right edge, at the middle of the side. */
export function linkHandlePoint(rect: Rect, zoom: number): Point {
  return {
    x: rect.x + rect.width + LINK_HANDLE_OFFSET / zoom,
    y: rect.y + rect.height / 2,
  };
}

/** Is point `c` on the rectangle's link handle? */
export function isOnLinkHandle(
  rect: Rect,
  c: Point,
  zoom: number,
  radius = ARROW_HANDLE_HIT_RADIUS,
): boolean {
  return dist(c, linkHandlePoint(rect, zoom)) <= radius / zoom;
}

/**
 * The side of the rectangle closest to the point (distance to each side's segment; ties in the order
 * `top`, `right`, `bottom`, `left`). Inside the rectangle, the closest border side.
 */
export function nearestSide(rect: Rect, p: Point): ArrowSide {
  const x1 = rect.x + rect.width;
  const y1 = rect.y + rect.height;
  const sides: readonly [ArrowSide, number][] = [
    ['top', distanceToSegment(p, { x: rect.x, y: rect.y }, { x: x1, y: rect.y })],
    ['right', distanceToSegment(p, { x: x1, y: rect.y }, { x: x1, y: y1 })],
    ['bottom', distanceToSegment(p, { x: rect.x, y: y1 }, { x: x1, y: y1 })],
    ['left', distanceToSegment(p, { x: rect.x, y: rect.y }, { x: rect.x, y: y1 })],
  ];
  let best = sides[0] as [ArrowSide, number];
  for (const side of sides) if (side[1] < best[1]) best = side;
  return best[0];
}

/** The stroke points as Konva's flat list `[x0, y0, x1, y1, …]`. */
export function flatPoints(path: readonly Point[]): number[] {
  const flat: number[] = [];
  for (const p of path) flat.push(p.x, p.y);
  return flat;
}

/** What is drawn of all arrows at a zoom: the strokes (minus the end the head covers), the heads and the dots. */
export interface ArrowStrokes {
  /** Flat list `[x0, y0, x1, y1, …]` of each solid arrow's stroke, minus the head stretch. */
  readonly bodies: readonly (readonly number[])[];
  /** The same for `elbow` arrows, which the drawing paints with sharp corners (square join). */
  readonly corners: readonly (readonly number[])[];
  /** The strokes of the dashed arrows (`look.line` `dashed`), painted in their own pass. */
  readonly dashedBodies: readonly (readonly number[])[];
  /** The same for the dashed `elbow` arrows. */
  readonly dashedCorners: readonly (readonly number[])[];
  /** Triangle of each head, flat list of three points (only the arrows whose `look.end` is `arrow`). */
  readonly heads: readonly (readonly number[])[];
  /** `[x, y, radius]` of each dot (`look.end` `dot`): its edge on the arrow's tip, painted in its own pass. */
  readonly dots: readonly (readonly number[])[];
  /** The bodies of the arrows with a look color, grouped by (color, line): one pass per group (decision 11 of #4300). */
  readonly colorBodies: readonly BodyGroup[];
  /** The markers the legacy lists do not hold (a color, a start marker, a new shape), grouped by (color, marker). */
  readonly markers: readonly MarkerGroup[];
}

/** The bodies of the arrows that share a look color and line. */
export interface BodyGroup {
  readonly color: string;
  readonly line: ArrowLook['line'];
  readonly bodies: readonly (readonly number[])[];
  readonly corners: readonly (readonly number[])[];
}

/** The markers that share a color and shape: flat points of each (`[x, y, radius]` for a dot). `color` null: the canvas's. */
export interface MarkerGroup {
  readonly color: string | null;
  readonly marker: ArrowLook['end'];
  readonly shapes: readonly (readonly number[])[];
}

/** Stroke points closer than this (screen px) to each other do not change what is seen. */
const DRAW_SPACING = 2;

/** The stroke without points within `spacing` of the previous kept one (first and last stay). */
export function thinPath(path: readonly Point[], spacing: number): Point[] {
  const first = path[0];
  if (!first) return [];
  const out: Point[] = [first];
  for (let i = 1; i < path.length - 1; i++) {
    const p = path[i] as Point;
    if (dist(p, out[out.length - 1] as Point) >= spacing) out.push(p);
  }
  if (path.length > 1) out.push(path[path.length - 1] as Point);
  return out;
}

/** Where each kind of drawing goes: the solid or the dashed lists of bodies and corners. */
interface StrokeLists {
  readonly bodies: number[][];
  readonly corners: number[][];
  readonly dashedBodies: number[][];
  readonly dashedCorners: number[][];
  readonly heads: number[][];
  readonly dots: number[][];
  readonly colorBodies: Map<
    string,
    { color: string; line: ArrowLook['line']; bodies: number[][]; corners: number[][] }
  >;
  readonly markers: Map<
    string,
    { color: string | null; marker: ArrowLook['end']; shapes: number[][] }
  >;
}

/** Where a body goes: a group of its color and line, or the legacy lists (no color). */
function bodyList(lists: StrokeLists, look: ArrowLook, elbow: boolean): number[][] {
  const dashed = look.line === 'dashed';
  if (look.color !== null) {
    const key = `${look.color}|${look.line}`;
    let group = lists.colorBodies.get(key);
    if (!group) {
      group = { color: look.color, line: look.line, bodies: [], corners: [] };
      lists.colorBodies.set(key, group);
    }
    return elbow ? group.corners : group.bodies;
  }
  if (elbow) return dashed ? lists.dashedCorners : lists.corners;
  return dashed ? lists.dashedBodies : lists.bodies;
}

/** Adds a marker to the legacy lists (no color, an arrow or a dot end) or to the group of its color and shape. */
function addMarker(
  lists: StrokeLists,
  look: ArrowLook,
  marker: ArrowLook['end'],
  isEnd: boolean,
  points: number[],
): void {
  if (look.color === null && isEnd && marker === 'arrow')
    return void lists.heads.push(points);
  if (look.color === null && isEnd && marker === 'dot')
    return void lists.dots.push(points);
  const key = `${look.color ?? ''}|${marker}`;
  let group = lists.markers.get(key);
  if (!group) {
    group = { color: look.color, marker, shapes: [] };
    lists.markers.set(key, group);
  }
  group.shapes.push(points);
}

/** Adds one arrow's drawing to the lists. */
function addShape(
  lists: StrokeLists,
  shape: ArrowShape,
  zoom: number,
  length: number,
): void {
  const tip = shape.path[shape.path.length - 1];
  if (!tip) return;
  const { look } = shape;
  // No head (`headPx` 0: the short arrow, only the stroke): the stroke goes to the end, no marker.
  const trimmed = length > 0 ? pathBehindMarkers(shape.path, look, length) : shape.path;
  const elbow = shape.arrow.style === 'elbow';
  // The corner is not thinned: dropping a point near another would eat a short section's bend.
  const flat = flatPoints(elbow ? trimmed : thinPath(trimmed, DRAW_SPACING / zoom));
  bodyList(lists, look, elbow).push(flat);
  if (length <= 0) return;
  if (look.end !== 'none') {
    addMarker(
      lists,
      look,
      look.end,
      true,
      markerPoints(look.end, tip, headDirection(shape.path), length),
    );
  }
  const first = shape.path[0];
  if (look.start !== 'none' && first) {
    addMarker(
      lists,
      look,
      look.start,
      false,
      markerPoints(look.start, first, startDirection(shape.path), length),
    );
  }
}

/**
 * The drawing of the arrows at `zoom`, with a head of `headPx` screen px: its length in canvas units
 * is `headPx / zoom` (the dot's diameter too). It only depends on the shapes and the zoom (pan does not recompute).
 */
export function arrowStrokes(
  shapes: readonly ArrowShape[],
  zoom: number,
  headPx: number,
): ArrowStrokes {
  const length = headPx / zoom;
  const lists: StrokeLists = {
    bodies: [],
    corners: [],
    dashedBodies: [],
    dashedCorners: [],
    heads: [],
    dots: [],
    colorBodies: new Map(),
    markers: new Map(),
  };
  for (const shape of shapes) addShape(lists, shape, zoom, length);
  return {
    ...lists,
    colorBodies: [...lists.colorBodies.values()],
    markers: [...lists.markers.values()],
  };
}

/**
 * The start and end markers other than `none` of the arrows, as `<marker>:<count>` sorted by marker and joined by
 * commas (`arrow:3,dot:2`); empty with none (`data-arrows-markers`).
 */
export function formatArrowMarkers(shapes: readonly ArrowShape[]): string {
  return formatMarkerCounts(countArrowMarkers(shapes));
}

/** How many ends of the shapes carry each marker (the `none` ones are not counted). */
export function countArrowMarkers(
  shapes: readonly ArrowShape[],
  into: Map<string, number> = new Map(),
): Map<string, number> {
  for (const { look } of shapes) {
    for (const marker of [look.start, look.end]) {
      if (marker !== 'none') into.set(marker, (into.get(marker) ?? 0) + 1);
    }
  }
  return into;
}

/** The counts as `<marker>:<count>` pairs sorted by marker name, comma-separated. */
export function formatMarkerCounts(counts: ReadonlyMap<string, number>): string {
  return [...counts]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([marker, count]) => `${marker}:${count}`)
    .join(',');
}
