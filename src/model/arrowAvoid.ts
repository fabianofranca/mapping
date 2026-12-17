import type { ArrowPoint, ArrowSide, ArrowStyle, Rect } from './types';

// The automatic route of an arrow goes around the screens (stage #5409, A1; decisions 10 to 13 and 15). Pure: no
// browser API, no project; `arrows.ts` feeds it the obstacles (the canvas rectangles of the page's containers) and
// takes the route back. The search is orthogonal: the shortest path, with a penalty per bend, over the grid of the
// obstacles' edges grown by the clearance and of the ends' stubs, leaving and arriving perpendicular to the sides.
// `elbow` draws that path, `straight` draws it pulled taut and `curve` rounds its corners (`roundedPath`).

/** Clearance kept from a screen: the elbow's stub (`ELBOW_STUB` in `arrows.ts`, which a test keeps equal). */
export const AVOID_CLEARANCE = 16;

/** What a route around the screens carries beyond its points: what the drawing and the handles need. */
export interface ArrowDetour {
  /**
   * The corners of the route as drawn, anchors left out: the orthogonal bends for `elbow` and `curve`, the taut
   * points for `straight`.
   */
  readonly bends: readonly ArrowPoint[];
  /** The obstacles the search read, as the canvas shape cache's key (compared by value). */
  readonly obstacles: readonly Rect[];
}

export interface AroundRoute {
  readonly points: readonly ArrowPoint[];
  readonly fromSide: ArrowSide;
  readonly toSide: ArrowSide;
  /** `elbow` only: the middle segments, as `ArrowRoute.lanes`. */
  readonly lanes: readonly { readonly axis: 'x' | 'y'; readonly value: number }[];
  readonly detour: ArrowDetour;
}

export interface AroundInput {
  readonly style: ArrowStyle;
  readonly fromRect: Rect;
  readonly toRect: Rect;
  /** A side chosen by the person (kept as given) or `null` (any of the four). */
  readonly fromSide: ArrowSide | null;
  readonly toSide: ArrowSide | null;
  /** The sides of the default route: the tie-break among the automatic ones. */
  readonly defaultFromSide: ArrowSide;
  readonly defaultToSide: ArrowSide;
  /** The midpoint of each side of the ends. */
  readonly fromAnchors: Readonly<Record<ArrowSide, ArrowPoint>>;
  readonly toAnchors: Readonly<Record<ArrowSide, ArrowPoint>>;
  /** Every obstacle of the page that holds neither end, in canvas units. */
  readonly obstacles: readonly Rect[];
}

const SIDES: readonly ArrowSide[] = ['top', 'bottom', 'left', 'right'];
/** Directions: 0 right, 1 down, 2 left, 3 up. */
const DX = [1, 0, -1, 0] as const;
const DY = [0, 1, 0, -1] as const;
const SIDE_DIR: Readonly<Record<ArrowSide, number>> = {
  right: 0,
  bottom: 1,
  left: 2,
  top: 3,
};
/** A bend costs this much length. */
const BEND_PENALTY = 2 * AVOID_CLEARANCE;
/** Breaks a tie in favor of the default route's side. */
const SIDE_TIE = 1e-3;
/** The strict-interior tests shrink the rectangle by this: touching the border is not crossing. */
const EPS = 1e-6;
/** Samples of each rounded corner. */
const CORNER_SAMPLES = 6;

const grow = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  width: r.width + 2 * by,
  height: r.height + 2 * by,
});

const unionOf = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
};

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x <= b.x + b.width &&
  b.x <= a.x + a.width &&
  a.y <= b.y + b.height &&
  b.y <= a.y + a.height;

/** Does the segment `p`→`q` pass through the open interior of `r`? A segment along the border does not. */
export function segmentCrossesRect(p: ArrowPoint, q: ArrowPoint, r: Rect): boolean {
  const x0 = r.x + EPS;
  const x1 = r.x + r.width - EPS;
  const y0 = r.y + EPS;
  const y1 = r.y + r.height - EPS;
  if (x0 > x1 || y0 > y1) return false;
  let t0 = 0;
  let t1 = 1;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const clip = (delta: number, to: number): boolean => {
    // `to`: the signed distance from `p` to the border that the delta moves toward
    if (delta === 0) return to >= 0;
    const t = to / delta;
    if (delta < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return (
    clip(-dx, p.x - x0) && clip(dx, x1 - p.x) && clip(-dy, p.y - y0) && clip(dy, y1 - p.y)
  );
}

/** Does the polyline cross any of the rectangles? */
export function polylineCrosses(
  points: readonly ArrowPoint[],
  rects: readonly Rect[],
): boolean {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as ArrowPoint;
    const b = points[i] as ArrowPoint;
    const lo = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) };
    const box = {
      x: lo.x,
      y: lo.y,
      width: Math.max(a.x, b.x) - lo.x,
      height: Math.max(a.y, b.y) - lo.y,
    };
    for (const r of rects) {
      if (overlaps(box, r) && segmentCrossesRect(a, b, r)) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// The orthogonal search

interface Heap {
  readonly cost: number[];
  readonly state: number[];
}

function push(h: Heap, cost: number, state: number): void {
  let i = h.cost.length;
  h.cost.push(cost);
  h.state.push(state);
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if ((h.cost[parent] as number) <= cost) break;
    h.cost[i] = h.cost[parent] as number;
    h.state[i] = h.state[parent] as number;
    i = parent;
  }
  h.cost[i] = cost;
  h.state[i] = state;
}

function pop(h: Heap): { cost: number; state: number } {
  const topCost = h.cost[0] as number;
  const topState = h.state[0] as number;
  const lastCost = h.cost.pop() as number;
  const lastState = h.state.pop() as number;
  const n = h.cost.length;
  if (n > 0) {
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= n) break;
      if (child + 1 < n && (h.cost[child + 1] as number) < (h.cost[child] as number))
        child++;
      if ((h.cost[child] as number) >= lastCost) break;
      h.cost[i] = h.cost[child] as number;
      h.state[i] = h.state[child] as number;
      i = child;
    }
    h.cost[i] = lastCost;
    h.state[i] = lastState;
  }
  return { cost: topCost, state: topState };
}

const sortedUnique = (values: number[]): number[] =>
  values.sort((a, b) => a - b).filter((v, i, all) => i === 0 || v !== all[i - 1]);

/** First index whose value is above `v` (strictly). */
function above(sorted: readonly number[], v: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((sorted[mid] as number) > v) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** First index whose value is at least `v`. */
function atLeast(sorted: readonly number[], v: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((sorted[mid] as number) >= v) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

interface Stubs {
  readonly side: ArrowSide;
  readonly anchor: ArrowPoint;
  readonly stub: ArrowPoint;
}

function stubsOf(
  anchors: Readonly<Record<ArrowSide, ArrowPoint>>,
  given: ArrowSide | null,
  clearance: number,
): Stubs[] {
  return SIDES.filter((s) => given === null || s === given).map((side) => {
    const anchor = anchors[side];
    const d = SIDE_DIR[side];
    return {
      side,
      anchor,
      stub: {
        x: anchor.x + (DX[d] as number) * clearance,
        y: anchor.y + (DY[d] as number) * clearance,
      },
    };
  });
}

interface Found {
  /** Anchor, stub, bends, stub, anchor. */
  readonly path: ArrowPoint[];
  readonly fromSide: ArrowSide;
  readonly toSide: ArrowSide;
}

interface Grid {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly ny: number;
  readonly nodeBlocked: Uint8Array;
  /** `(ix, iy)` → `(ix + 1, iy)` runs through the interior of a grown obstacle. */
  readonly hBlocked: Uint8Array;
  /** `(ix, iy)` → `(ix, iy + 1)` runs through the interior of a grown obstacle. */
  readonly vBlocked: Uint8Array;
}

/** Marks the nodes and edges of the grid that lie in the open interior of the grown obstacle. */
function blockInside(grid: Grid, g: Rect): void {
  const { xs, ys, ny } = grid;
  const xi0 = above(xs, g.x); // first x strictly inside
  const xi1 = atLeast(xs, g.x + g.width); // first x at or past the right edge
  const yi0 = above(ys, g.y);
  const yi1 = atLeast(ys, g.y + g.height);
  const cx0 = atLeast(xs, g.x); // the cell [i, i + 1] is inside when i >= cx0 and i + 1 <= xi1
  const cy0 = atLeast(ys, g.y);
  for (let ix = xi0; ix < xi1; ix++) {
    for (let iy = yi0; iy < yi1; iy++) grid.nodeBlocked[ix * ny + iy] = 1;
  }
  for (let iy = yi0; iy < yi1; iy++) {
    for (let ix = cx0; ix < xi1; ix++) grid.hBlocked[ix * ny + iy] = 1;
  }
  for (let ix = xi0; ix < xi1; ix++) {
    for (let iy = cy0; iy < yi1; iy++) grid.vBlocked[ix * ny + iy] = 1;
  }
}

/** The grid of the grown obstacles' edges and the ends' stubs, with what the obstacles block. */
function gridOf(grown: readonly Rect[], stubs: readonly ArrowPoint[]): Grid {
  const xs = sortedUnique([
    ...grown.flatMap((g) => [g.x, g.x + g.width]),
    ...stubs.map((s) => s.x),
  ]);
  const ys = sortedUnique([
    ...grown.flatMap((g) => [g.y, g.y + g.height]),
    ...stubs.map((s) => s.y),
  ]);
  const size = xs.length * ys.length;
  const grid: Grid = {
    xs,
    ys,
    ny: ys.length,
    nodeBlocked: new Uint8Array(size),
    hBlocked: new Uint8Array(size),
    vBlocked: new Uint8Array(size),
  };
  for (const g of grown) blockInside(grid, g);
  return grid;
}

const nodeAt = (grid: Grid, p: ArrowPoint): number =>
  atLeast(grid.xs, p.x) * grid.ny + atLeast(grid.ys, p.y);

/** Is the edge from node `n` one step in direction `nd` (to node `m`) free? */
function edgeFree(grid: Grid, n: number, m: number, nd: number): boolean {
  if (grid.nodeBlocked[m]) return false;
  const blocked = nd === 0 || nd === 2 ? grid.hBlocked : grid.vBlocked;
  return !blocked[nd === 0 || nd === 1 ? n : m];
}

interface Outcome {
  readonly state: number;
  readonly side: ArrowSide;
}

interface Walk {
  readonly parent: Int32Array;
  readonly outcome: Outcome | null;
}

/** The terminal cost of finishing at node `n` heading `dir`: `null` when it cannot finish there. */
function finishCost(
  input: AroundInput,
  side: ArrowSide | undefined,
  dir: number,
): number | null {
  if (side === undefined || dir === SIDE_DIR[side]) return null;
  const turn = dir === (SIDE_DIR[side] + 2) % 4 ? 0 : BEND_PENALTY;
  return turn + (side === input.defaultToSide ? 0 : SIDE_TIE);
}

interface Visit {
  readonly cost: number;
  readonly state: number;
  readonly dir: number;
}

/** The node one step from `n` in direction `nd` when that edge is free, else `-1`. */
function stepFrom(grid: Grid, n: number, nd: number): number {
  const { xs, ny } = grid;
  const jx = ((n / ny) | 0) + (DX[nd] as number);
  const jy = (n % ny) + (DY[nd] as number);
  if (jx < 0 || jy < 0 || jx >= xs.length || jy >= ny) return -1;
  const m = jx * ny + jy;
  return edgeFree(grid, n, m, nd) ? m : -1;
}

/** Pushes the states reachable from `visit` (no U-turn) that get cheaper. */
function relax(
  grid: Grid,
  visit: Visit,
  dist: Float64Array,
  parent: Int32Array,
  heap: Heap,
): void {
  const { xs, ys, ny } = grid;
  const n = (visit.state / 4) | 0;
  for (let nd = 0; nd < 4; nd++) {
    if (nd === (visit.dir + 2) % 4) continue;
    const m = stepFrom(grid, n, nd);
    if (m < 0) continue;
    const length =
      Math.abs((xs[(m / ny) | 0] as number) - (xs[(n / ny) | 0] as number)) +
      Math.abs((ys[m % ny] as number) - (ys[n % ny] as number));
    const next = visit.cost + length + (nd === visit.dir ? 0 : BEND_PENALTY);
    if (next < (dist[m * 4 + nd] as number)) {
      dist[m * 4 + nd] = next;
      parent[m * 4 + nd] = visit.state;
      push(heap, next, m * 4 + nd);
    }
  }
}

/** Dijkstra over (node, heading) states from the starts' stubs to the ends' stubs; one bend costs `BEND_PENALTY`. */
function walk(
  grid: Grid,
  input: AroundInput,
  starts: readonly Stubs[],
  finish: ReadonlyMap<number, ArrowSide>,
): Walk {
  const { xs, ny } = grid;
  const total = xs.length * ny * 4;
  const dist = new Float64Array(total).fill(Infinity);
  const parent = new Int32Array(total).fill(-1);
  const heap: Heap = { cost: [], state: [] };
  for (const s of starts) {
    const n = nodeAt(grid, s.stub);
    if (grid.nodeBlocked[n]) continue;
    const state = n * 4 + SIDE_DIR[s.side];
    dist[state] = s.side === input.defaultFromSide ? 0 : SIDE_TIE;
    push(heap, dist[state] as number, state);
  }
  let best = Infinity;
  let outcome: Outcome | null = null;
  while (heap.cost.length > 0) {
    const { cost, state } = pop(heap);
    if (cost >= best) break;
    if (cost > (dist[state] as number)) continue;
    const n = (state / 4) | 0;
    const dir = state % 4;
    const side = finish.get(n);
    const extra = finishCost(input, side, dir);
    if (extra !== null && cost + extra < best) {
      best = cost + extra;
      outcome = { state, side: side as ArrowSide };
    }
    relax(grid, { cost, state, dir }, dist, parent, heap);
  }
  return { parent, outcome };
}

/** The orthogonal search over the grown obstacles; `null` when no route exists. */
function search(input: AroundInput, obstacles: readonly Rect[]): Found | null {
  const starts = stubsOf(input.fromAnchors, input.fromSide, AVOID_CLEARANCE);
  const ends = stubsOf(input.toAnchors, input.toSide, AVOID_CLEARANCE);
  const grid = gridOf(
    obstacles.map((r) => grow(r, AVOID_CLEARANCE)),
    [...starts, ...ends].map((s) => s.stub),
  );
  const finish = new Map(ends.map((e) => [nodeAt(grid, e.stub), e.side] as const));
  const { parent, outcome } = walk(grid, input, starts, finish);
  if (!outcome) return null;
  const stubs: ArrowPoint[] = [];
  for (let s = outcome.state; s >= 0; s = parent[s] as number) {
    const n = (s / 4) | 0;
    stubs.push({
      x: grid.xs[(n / grid.ny) | 0] as number,
      y: grid.ys[n % grid.ny] as number,
    });
  }
  stubs.reverse();
  const first = stubs[0] as ArrowPoint;
  const exit = starts.find((s) => s.stub.x === first.x && s.stub.y === first.y);
  const arrive = ends.find((s) => s.side === outcome.side);
  if (!exit || !arrive) return null;
  return {
    path: [exit.anchor, ...stubs, arrive.anchor],
    fromSide: exit.side,
    toSide: arrive.side,
  };
}

/** Drops repeated points and the points that sit on a straight run. */
function simplified(points: readonly ArrowPoint[]): ArrowPoint[] {
  const out: ArrowPoint[] = [];
  for (const pt of points) {
    const prev = out[out.length - 1];
    if (prev && prev.x === pt.x && prev.y === pt.y) continue;
    out.push(pt);
  }
  for (let i = out.length - 2; i >= 1; i--) {
    const a = out[i - 1] as ArrowPoint;
    const b = out[i] as ArrowPoint;
    const c = out[i + 1] as ArrowPoint;
    if ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) out.splice(i, 1);
  }
  return out;
}

/** The middle segments of an orthogonal polyline as `elbow` lanes: a vertical one fixes `x`, a horizontal one `y`. */
function lanesOf(points: readonly ArrowPoint[]): { axis: 'x' | 'y'; value: number }[] {
  const lanes: { axis: 'x' | 'y'; value: number }[] = [];
  for (let j = 1; j + 2 < points.length; j++) {
    const a = points[j] as ArrowPoint;
    const b = points[j + 1] as ArrowPoint;
    lanes.push(a.x === b.x ? { axis: 'x', value: a.x } : { axis: 'y', value: a.y });
  }
  return lanes;
}

/** The polyline pulled taut: a corner goes while the segment between its neighbors crosses no obstacle. */
function taut(points: readonly ArrowPoint[], grown: readonly Rect[]): ArrowPoint[] {
  const out: ArrowPoint[] = [points[0] as ArrowPoint];
  let i = 0;
  const last = points.length - 1;
  while (i < last) {
    let j = last;
    while (
      j > i + 1 &&
      polylineCrosses([points[i] as ArrowPoint, points[j] as ArrowPoint], grown)
    )
      j--;
    out.push(points[j] as ArrowPoint);
    i = j;
  }
  return out;
}

/** The search window: the ends' bounding box grown by its larger side plus the clearance. */
export function searchWindowOf(fromRect: Rect, toRect: Rect): Rect {
  const ends = unionOf(fromRect, toRect);
  return grow(ends, Math.max(ends.width, ends.height) + AVOID_CLEARANCE);
}

/** Do the two rectangles touch or overlap? */
export const rectsTouch = overlaps;

/**
 * The route around the obstacles, or `null` when there is none (an end enclosed by screens): the search runs inside the
 * window of the ends' bounding box grown by its larger side plus the clearance, and widens to every obstacle only when
 * the window gives no route (or a route that a farther obstacle crosses).
 */
export function routeAround(input: AroundInput): AroundRoute | null {
  const all = input.obstacles;
  const searchWindow = searchWindowOf(input.fromRect, input.toRect);
  const near = all.filter((r) => overlaps(searchWindow, r));
  const everyGrown = all.map((r) => grow(r, AVOID_CLEARANCE));
  let read: readonly Rect[] = near;
  let found = search(input, near);
  if (found && near.length < all.length && polylineCrosses(found.path, everyGrown))
    found = null;
  if (!found && near.length < all.length) {
    read = all;
    found = search(input, all);
  }
  if (!found) return null;
  const orthogonal = simplified(found.path);
  const interior = (pts: readonly ArrowPoint[]) => pts.slice(1, -1);
  if (input.style === 'straight') {
    const pulled = taut(orthogonal, everyGrown);
    return {
      points: pulled,
      fromSide: found.fromSide,
      toSide: found.toSide,
      lanes: [],
      detour: { bends: interior(pulled), obstacles: read },
    };
  }
  return {
    points: orthogonal,
    fromSide: found.fromSide,
    toSide: found.toSide,
    lanes: input.style === 'elbow' ? lanesOf(orthogonal) : [],
    detour: { bends: interior(orthogonal), obstacles: read },
  };
}

// ---------------------------------------------------------------------------
// The rounded corners of `curve`

/**
 * The polyline with each corner rounded by a quadratic curve: the radius is at most `radius` and at most half of each
 * of the two segments that meet there (smaller on a short segment), so the stroke never leaves the corner's own
 * quadrant and never enters a screen the polyline goes around.
 */
export function roundedPath(points: readonly ArrowPoint[], radius: number): ArrowPoint[] {
  if (points.length < 3 || radius <= 0) return [...points];
  const out: ArrowPoint[] = [points[0] as ArrowPoint];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1] as ArrowPoint;
    const b = points[i] as ArrowPoint;
    const c = points[i + 1] as ArrowPoint;
    const lenIn = Math.hypot(b.x - a.x, b.y - a.y);
    const lenOut = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(radius, lenIn / 2, lenOut / 2);
    if (r <= 0) {
      out.push(b);
      continue;
    }
    const p0 = { x: b.x + ((a.x - b.x) / lenIn) * r, y: b.y + ((a.y - b.y) / lenIn) * r };
    const p2 = {
      x: b.x + ((c.x - b.x) / lenOut) * r,
      y: b.y + ((c.y - b.y) / lenOut) * r,
    };
    for (let k = 0; k <= CORNER_SAMPLES; k++) {
      const t = k / CORNER_SAMPLES;
      const u = 1 - t;
      out.push({
        x: u * u * p0.x + 2 * u * t * b.x + t * t * p2.x,
        y: u * u * p0.y + 2 * u * t * b.y + t * t * p2.y,
      });
    }
  }
  out.push(points[points.length - 1] as ArrowPoint);
  return out;
}
