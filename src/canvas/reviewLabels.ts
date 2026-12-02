// Placement of the review labels (stage #3206, RV3, decision 6): the created markings' names
// outside their top-start edge and the removed ones' struck names at the first free place around
// their rectangle. Pure (no DOM, no Konva): rectangles and label sizes in, positions and widths
// out, all in screen px. The guarantee: a placed label intersects no obstacle (the markings' name
// headers, the review badges, the labels fixed in place) and no label placed before it.
import type { Rect } from '../model';

/** The four places outside a rectangle, in the order they are tried. */
export type LabelPlace = 'top-start' | 'bottom-start' | 'top-end' | 'bottom-end';
export const LABEL_PLACES: readonly LabelPlace[] = [
  'top-start',
  'bottom-start',
  'top-end',
  'bottom-end',
];

/** Distance between a label and the edge it sits outside of (screen px). */
export const LABEL_GAP = 2;
/** How many label heights a place is stepped outward before the search leaves it. */
export const LABEL_MAX_STEPS = 4;
/** Room a label keeps from an obstacle (the text's halo), on every side. */
const LABEL_PAD = 1;
/** Narrowest free run a truncated label is worth drawing in (an ellipsis and a glyph). */
const MIN_RUN = 12;
/** Side of a cell of the obstacle grid (screen px). */
const CELL = 64;
/** A rectangle that spans more cells than this is kept in a short list, scanned every time. */
const MAX_CELLS = 64;

/** A created marking's name, drawn outside its top-start edge in the review. */
export interface CreatedName {
  readonly id: string;
  readonly name: string;
  /** The marking's rectangle on the canvas. */
  readonly rect: Rect;
}

/** What the markings' renderer hands the review's labels: its name headers and the created names. */
export interface ReviewLabelSource {
  /** The created markings' names, in drawing order (their own header stays off). */
  readonly createdNames: readonly CreatedName[];
  /** The name headers drawn in the last frame (canvas). */
  headerRects(): readonly Rect[];
  /** Bumps when a header, or the set of created names, changed (the labels must be placed again). */
  readonly headersRevision?: number;
}

export interface LabelRequest {
  readonly key: string;
  /** The rectangle the label is outside of (screen px). */
  readonly anchor: Rect;
  /** The label's natural size (screen px). */
  readonly size: { readonly width: number; readonly height: number };
  /** The places to try, in order. */
  readonly places: readonly LabelPlace[];
  /** The anchor's container, for the margin search; `null` (a container, a canvas marking): none. */
  readonly container: Rect | null;
}

export interface PlacedLabel {
  readonly key: string;
  /** Left edge and top of the label's rectangle. */
  readonly x: number;
  readonly y: number;
  /** The width it takes: the natural one, or the free run when `truncated`. */
  readonly width: number;
  /** The width is cut: the label ends in an ellipsis. */
  readonly truncated: boolean;
}

interface Candidate {
  readonly x: number;
  readonly y: number;
  /** The label grows to the right from `x` ('start') or to the left from `x + width` ('end'). */
  readonly align: 'start' | 'end';
}

/** Rectangles by grid cell, so a label only tests the few obstacles near it. */
class ObstacleIndex {
  private readonly cells = new Map<number, Rect[]>();
  private readonly big: Rect[] = [];

  constructor(obstacles: readonly Rect[]) {
    for (const rect of obstacles) this.add(rect);
  }

  add(rect: Rect): void {
    const [x0, y0, x1, y1] = cellRange(rect);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_CELLS) {
      this.big.push(rect);
      return;
    }
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const key = cellKey(cx, cy);
        const list = this.cells.get(key);
        if (list) list.push(rect);
        else this.cells.set(key, [rect]);
      }
    }
  }

  /** The obstacles that may intersect `area` (a superset; each can come more than once). */
  near(area: Rect): readonly Rect[] {
    const [x0, y0, x1, y1] = cellRange(area);
    const found: Rect[] = [...this.big];
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const list = this.cells.get(cellKey(cx, cy));
        if (list) found.push(...list);
      }
    }
    return found;
  }
}

function cellRange(rect: Rect): [number, number, number, number] {
  return [
    Math.floor(rect.x / CELL),
    Math.floor(rect.y / CELL),
    Math.floor((rect.x + rect.width) / CELL),
    Math.floor((rect.y + rect.height) / CELL),
  ];
}

/** Unique for cells within ±1M of the origin (64 M px), far beyond any frame. */
function cellKey(cx: number, cy: number): number {
  return cx * 2_097_152 + cy;
}

function intersects(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function grow(rect: Rect, by: number): Rect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    width: rect.width + 2 * by,
    height: rect.height + 2 * by,
  };
}

/** The label's rectangle at a candidate, with its natural width. */
function boxAt(c: Candidate, width: number, height: number): Rect {
  return { x: c.align === 'start' ? c.x : c.x - width, y: c.y, width, height };
}

function free(index: ObstacleIndex, box: Rect): boolean {
  const padded = grow(box, LABEL_PAD);
  return !index.near(padded).some((o) => intersects(padded, o));
}

/** A place at `step` label heights away from the anchor's edge (step 0: the place itself). */
function placeCandidate(
  anchor: Rect,
  place: LabelPlace,
  height: number,
  step: number,
): Candidate {
  const top = place === 'top-start' || place === 'top-end';
  const start = place === 'top-start' || place === 'bottom-start';
  const y = top
    ? anchor.y - LABEL_GAP - height - step * height
    : anchor.y + anchor.height + LABEL_GAP + step * height;
  return start
    ? { x: anchor.x, y, align: 'start' }
    : { x: anchor.x + anchor.width, y, align: 'end' };
}

/** Every candidate in the order they are tried: the places, stepped outward, then the margin. */
function* candidates(request: LabelRequest): Generator<Candidate> {
  const { anchor, size, places, container } = request;
  for (let step = 0; step <= LABEL_MAX_STEPS; step++) {
    for (const place of places) yield placeCandidate(anchor, place, size.height, step);
  }
  if (!container) return;
  // Outside the container's margin: above its top edge and below its bottom edge, at the start x.
  for (let step = 0; step <= LABEL_MAX_STEPS; step++) {
    yield {
      x: anchor.x,
      y: container.y - LABEL_GAP - size.height - step * size.height,
      align: 'start',
    };
    yield {
      x: anchor.x,
      y: container.y + container.height + LABEL_GAP + step * size.height,
      align: 'start',
    };
  }
}

/**
 * The width a label may take at `candidate` before it hits an obstacle: from its start to the
 * first obstacle on its way (to the right for 'start', to the left for 'end'); 0 when the very
 * start is taken.
 */
function freeRun(index: ObstacleIndex, c: Candidate, size: LabelRequest['size']): number {
  const natural = boxAt(c, size.width, size.height);
  const band = grow(natural, LABEL_PAD);
  let run = size.width;
  for (const o of index.near(band)) {
    if (!intersects(band, o)) continue;
    const room =
      c.align === 'start' ? o.x - LABEL_PAD - c.x : c.x - (o.x + o.width) - LABEL_PAD;
    run = Math.min(run, Math.max(0, room));
  }
  return run;
}

/** Last resort of the last resort: above every obstacle and the anchor, where nothing can be. */
function aboveEverything(all: readonly Rect[], request: LabelRequest): Candidate {
  let top = request.container
    ? Math.min(request.anchor.y, request.container.y)
    : request.anchor.y;
  for (const o of all) top = Math.min(top, o.y);
  return {
    x: request.anchor.x,
    y: top - LABEL_GAP - request.size.height - LABEL_PAD,
    align: 'start',
  };
}

/**
 * Places `requests` in order, each against `obstacles` and the labels placed before it.
 *
 * Per label: the first free of its `places` (step 0), then each place stepped outward one label
 * height at a time up to `LABEL_MAX_STEPS`, then above and below the container's margin; only
 * when all of those are taken, the candidate with the widest free run, truncated to that run
 * (`truncated: true`: the caller draws an ellipsis). A run too narrow to read goes above every
 * obstacle instead, so a label never overlaps anything.
 */
export function placeReviewLabels(
  obstacles: readonly Rect[],
  requests: readonly LabelRequest[],
): PlacedLabel[] {
  const index = new ObstacleIndex(obstacles);
  const all: Rect[] = [...obstacles];
  const placed: PlacedLabel[] = [];
  for (const request of requests) {
    const label = placeOne(index, all, request);
    placed.push(label);
    const box: Rect = {
      x: label.x,
      y: label.y,
      width: label.width,
      height: request.size.height,
    };
    index.add(box);
    all.push(box);
  }
  return placed;
}

function placeOne(
  index: ObstacleIndex,
  all: readonly Rect[],
  request: LabelRequest,
): PlacedLabel {
  const { size, key } = request;
  const tried: Candidate[] = [];
  for (const c of candidates(request)) {
    const box = boxAt(c, size.width, size.height);
    if (free(index, box))
      return { key, x: box.x, y: box.y, width: size.width, truncated: false };
    tried.push(c);
  }
  // Every candidate is taken: the widest free run, with an ellipsis.
  let best: { c: Candidate; run: number } | null = null;
  for (const c of tried) {
    const run = freeRun(index, c, size);
    if (run >= MIN_RUN && (best === null || run > best.run)) best = { c, run };
  }
  if (best !== null) {
    const width = Math.min(size.width, best.run);
    const x = best.c.align === 'start' ? best.c.x : best.c.x - width;
    return { key, x, y: best.c.y, width, truncated: width < size.width };
  }
  const c = aboveEverything(all, request);
  return { key, x: c.x, y: c.y, width: size.width, truncated: false };
}
