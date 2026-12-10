// Geometry of the markings on the canvas: image ↔ canvas conversions, hit-test,
// drawing and resizing. Pure functions, tested in `tests/canvas/`.
import {
  IDENTITY_PLACEMENT,
  MIN_MARKING_SIZE,
  area,
  bottom,
  clamp,
  right,
  type Marking,
  type Placement,
  type Rect,
  type ResizeAxes,
  type Size,
} from '../model';
import {
  CORNERS,
  EDGES,
  cornerPoint,
  edgePoint,
  pointInRect,
  type Corner,
  type Handle,
} from './imageGeometry';
import type { Point } from './viewport';

/** The marking's rectangle on the canvas, given the image position. */
export function markingCanvasRect(placement: Placement, rect: Rect): Rect {
  return {
    x: placement.x + rect.x * placement.scale,
    y: placement.y + rect.y * placement.scale,
    width: rect.width * placement.scale,
    height: rect.height * placement.scale,
  };
}

/**
 * Position of a marking's space in the frame: the container's (with the preview of an image
 * gesture applied) or the identity, on the canvas (`containerId` null). `undefined` if the
 * container is not in the map.
 */
export function placementOfSpace(
  placements: ReadonlyMap<string, Placement>,
  containerId: string | null,
): Placement | undefined {
  return containerId === null ? IDENTITY_PLACEMENT : placements.get(containerId);
}

/** Canvas point in image pixels (not rounded). */
export function canvasToImagePixel(placement: Placement, p: Point): Point {
  return {
    x: (p.x - placement.x) / placement.scale,
    y: (p.y - placement.y) / placement.scale,
  };
}

/**
 * (Integer) rectangle between two drawing points, limited to the image borders (image
 * pixels). Without `image` it is the drawing on the canvas (v13): canvas units, no limit. It may end up
 * smaller than the minimum: see `isDrawableRect`.
 */
export function rectFromPoints(
  a: Point,
  b: Point,
  image: { readonly width: number; readonly height: number } | null,
): Rect {
  const lo = (v: number, size: number) => (image ? clamp(v, 0, size) : v);
  const x0 = Math.round(lo(Math.min(a.x, b.x), image?.width ?? 0));
  const x1 = Math.round(lo(Math.max(a.x, b.x), image?.width ?? 0));
  const y0 = Math.round(lo(Math.min(a.y, b.y), image?.height ?? 0));
  const y1 = Math.round(lo(Math.max(a.y, b.y), image?.height ?? 0));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function isDrawableRect(rect: Rect): boolean {
  return rect.width >= MIN_MARKING_SIZE && rect.height >= MIN_MARKING_SIZE;
}

/**
 * Markings of the space under the point (container pixels, or canvas units with
 * null `containerId`): the innermost first, followed by the ancestors up to the root. Each root's tree is
 * drawn whole, in array order (stage #3350), so the topmost drawing is in the tree of the **latest root**
 * that has a marking under the point. Inside that tree the innermost is the deepest in the hierarchy; on a
 * tie, the one with the smaller area and then the last in the array.
 * Floating ones are left out (they get their turn first, in `floatingAt`): they do not belong to
 * the chain.
 */
export function markingChainAt(
  markings: readonly Marking[],
  containerId: string | null,
  p: Point,
): Marking[] {
  const byId = new Map(markings.map((m) => [m.id, m]));
  const position = new Map(markings.map((m, i) => [m.id, i]));
  // Depth in the hierarchy and the array position of the root of the marking's tree.
  const place = (m: Marking) => {
    let depth = 0;
    let root = m;
    while (root.parentId !== null && depth <= byId.size) {
      const parent = byId.get(root.parentId);
      if (!parent) break;
      depth++;
      root = parent;
    }
    return { depth, root: position.get(root.id) ?? 0 };
  };
  let best: Marking | null = null;
  let bestPlace = { depth: -1, root: -1 };
  for (const m of markings) {
    if (m.floating || m.containerId !== containerId || !pointInRect(p, m.rect)) continue;
    const at = place(m);
    const wins =
      !best ||
      at.root > bestPlace.root ||
      (at.root === bestPlace.root &&
        (at.depth > bestPlace.depth ||
          (at.depth === bestPlace.depth && area(m.rect) <= area(best.rect))));
    if (wins) {
      best = m;
      bestPlace = at;
    }
  }
  const chain: Marking[] = [];
  for (let m: Marking | undefined = best ?? undefined; m;) {
    chain.push(m);
    if (chain.length > byId.size) break;
    m = m.parentId === null ? undefined : byId.get(m.parentId);
  }
  return chain;
}

/**
 * Floating markings under the canvas point (canvas units), the top one first (the last
 * in the array is drawn on top). The floating one is the first to receive the touch wherever it is.
 */
export function floatingAt(markings: readonly Marking[], p: Point): Marking[] {
  const hits: Marking[] = [];
  for (let i = markings.length - 1; i >= 0; i--) {
    const m = markings[i];
    if (m?.floating && pointInRect(p, m.rect)) hits.push(m);
  }
  return hits;
}

/**
 * Touch selection: the innermost in the chain. Touching the same point again
 * (`repeat`) goes up to the parent and, after the root, returns to the innermost.
 */
export function nextInChain(
  chain: readonly string[],
  current: string | null,
  repeat: boolean,
): string | null {
  const first = chain[0];
  if (first === undefined) return null;
  const index = current === null ? -1 : chain.indexOf(current);
  if (repeat && index >= 0) return chain[(index + 1) % chain.length] ?? first;
  return first;
}

/**
 * Minimum of an ordinary marking in gestures (a component-drawing one passes its own, of 1 px or
 * more).
 */
const DEFAULT_MIN_SIZE: Size = { width: MIN_MARKING_SIZE, height: MIN_MARKING_SIZE };

export interface RectLimits {
  /**
   * Area where the marking must stay: its container (its pixels); `null` for a canvas
   * marking (no limit). Children do not limit: resizing is free and does not move them.
   */
  readonly outer: Rect | null;
}

/**
 * The handles a marking shows: the four corners of an observation marking (`axes` absent); for a materialized one,
 * the two edges of each axis with a field, plus the corners when both have one, and none otherwise.
 */
export function handlesFor(axes: ResizeAxes | undefined): readonly Handle[] {
  if (axes === undefined) return CORNERS;
  const edges = EDGES.filter((e) => (e === 'e' || e === 'w' ? axes.width : axes.height));
  return axes.width === true && axes.height === true ? [...CORNERS, ...edges] : edges;
}

/** The point of the rectangle a handle sits on: the corner itself or the middle of the edge. */
export function handlePoint(rect: Rect, handle: Handle): Point {
  return handle.length === 2
    ? cornerPoint(rect, handle as Corner)
    : edgePoint(rect, handle as 'n' | 'e' | 's' | 'w');
}

/** The closest of `handles` within `radius` (canvas) of the point, or `null`. */
export function handleAt(
  rect: Rect,
  p: Point,
  radius: number,
  handles: readonly Handle[],
): Handle | null {
  let best: Handle | null = null;
  let bestDistance = Infinity;
  for (const handle of handles) {
    const c = handlePoint(rect, handle);
    const d = Math.max(Math.abs(c.x - p.x), Math.abs(c.y - p.y));
    if (d <= radius && d < bestDistance) {
      best = handle;
      bestDistance = d;
    }
  }
  return best;
}

/** The edge of an axis a handle moves: the low one (left/top), the high one (right/bottom) or none. */
type Moved = 'low' | 'high' | null;

/** The edges each handle moves, per axis: a corner moves one edge of each axis, an edge one edge of its own axis. */
const MOVED: Readonly<Record<Handle, { readonly x: Moved; readonly y: Moved }>> = {
  nw: { x: 'low', y: 'low' },
  ne: { x: 'high', y: 'low' },
  sw: { x: 'low', y: 'high' },
  se: { x: 'high', y: 'high' },
  n: { x: null, y: 'low' },
  s: { x: null, y: 'high' },
  w: { x: 'low', y: null },
  e: { x: 'high', y: null },
};

/** One axis of a resize: the moved edge follows the pointer within `[low, high]` and the minimum; the other stays. */
function resizeAxis(
  start: readonly [number, number],
  moved: Moved,
  pointer: number,
  limit: readonly [number, number],
  min: number,
): readonly [number, number] {
  const [first, last] = start;
  if (moved === 'high') return [first, clamp(pointer, first + min, limit[1])];
  if (moved === 'low') return [clamp(pointer, limit[0], last - min), last];
  return start;
}

/**
 * Resizes by the `handle` (the opposite corner or edge stays fixed), following the pointer in the marking's space
 * (container pixels or canvas units). A corner moves two edges, an edge only its own. The result is an integer, has
 * the minimum size and stays inside `outer`, if any.
 */
export function resizeMarkingRect(
  start: Rect,
  handle: Handle,
  pointer: Point,
  limits: RectLimits,
  min: Size = DEFAULT_MIN_SIZE,
): Rect {
  const { outer } = limits;
  const moved = MOVED[handle];
  const [x0, x1] = resizeAxis(
    [start.x, right(start)],
    moved.x,
    Math.round(pointer.x),
    outer ? [outer.x, right(outer)] : [-Infinity, Infinity],
    min.width,
  );
  const [y0, y1] = resizeAxis(
    [start.y, bottom(start)],
    moved.y,
    Math.round(pointer.y),
    outer ? [outer.y, bottom(outer)] : [-Infinity, Infinity],
    min.height,
  );
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * Touch radius of the handles (screen px) for a rectangle whose shortest side measures
 * `minSide` px on screen: it shrinks on small markings, so that move area is left over,
 * without going below 12 (24 px area).
 */
export function handleHitRadius(minSide: number, max = 22, min = 12): number {
  return clamp(minSide / 3, min, max);
}
