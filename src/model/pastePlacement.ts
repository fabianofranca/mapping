import { IMAGE_GAP, nearestFreeSpotIn } from './containers';
import { bottom, clamp, rectsOverlap, right } from './geometry';
import type { Rect } from './types';

// Where a pasted block lands (stage #3249, decision 6). The block is a box B in the units of the space it lands in
// (container pixels, or canvas units); every function answers the top-left corner, in whole units, and never reads
// the project: the paste hands it rectangles. Pure.

/** The gap between a pasted block and the marking it lands beside (pixels of the space or canvas units). */
export const PASTE_GAP = 16;

export interface PastePoint {
  readonly x: number;
  readonly y: number;
}

export interface PasteSize {
  readonly width: number;
  readonly height: number;
}

// `size` may be a whole rectangle (the paste hands its block's box): only its extent counts, never its position.
const boxAt = (size: PasteSize, at: PastePoint): Rect => ({
  x: at.x,
  y: at.y,
  width: size.width,
  height: size.height,
});

/** The corner that centers a box of `size` on `point`, in whole units. */
export function centeredOn(size: PasteSize, point: PastePoint): PastePoint {
  return {
    x: Math.round(point.x - size.width / 2),
    y: Math.round(point.y - size.height / 2),
  };
}

/** The nearest spot to `wanted` that overlaps none of `obstacles` (inside `area` when there is one), whole units. */
function freeSpot(
  size: PasteSize,
  wanted: PastePoint,
  obstacles: readonly Rect[],
  area: Rect | null,
): PastePoint | null {
  return nearestFreeSpotIn(obstacles, size.width, size.height, wanted, area, PASTE_GAP);
}

/** Does the box overlap any obstacle, or leave `area`? */
function isTaken(box: Rect, obstacles: readonly Rect[], area: Rect | null): boolean {
  if (obstacles.some((o) => rectsOverlap(box, o))) return true;
  return (
    area !== null &&
    (box.x < area.x ||
      box.y < area.y ||
      right(box) > right(area) ||
      bottom(box) > bottom(area))
  );
}

/**
 * Nothing selected: B centered on `point` on the canvas. When that overlaps a container's footprint (inside it,
 * across its edge or around it) B goes to the nearest spot that overlaps none, which lies beside the edge of the
 * container nearest the point (owner's answer P4): a pasted marking never enters a screen nor wraps one.
 */
export function placeOnCanvas(
  size: PasteSize,
  point: PastePoint,
  containers: readonly Rect[],
): PastePoint {
  const wanted = centeredOn(size, point);
  if (!isTaken(boxAt(size, wanted), containers, null)) return wanted;
  return freeSpot(size, wanted, containers, null) ?? wanted;
}

/**
 * Inside a container (`bounds`, its pixel rectangle): B centered on `point` when the point is inside the container,
 * otherwise on the container's center, then clamped inside. The box must fit (`fits`).
 */
export function placeInContainer(
  size: PasteSize,
  point: PastePoint | null,
  bounds: Rect,
): PastePoint {
  const inside =
    point !== null &&
    point.x >= bounds.x &&
    point.x <= right(bounds) &&
    point.y >= bounds.y &&
    point.y <= bottom(bounds);
  const center = inside
    ? point
    : { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const wanted = centeredOn(size, center);
  return clampedIn(size, wanted, bounds);
}

/** Does a box of `size` fit in `area`? */
export function fits(size: PasteSize, area: Rect): boolean {
  return size.width <= area.width && size.height <= area.height;
}

/** The corner nearest `wanted` that keeps a box of `size` inside `area` (whole units; it starts at the area's corner when it does not fit). */
function clampedIn(size: PasteSize, wanted: PastePoint, area: Rect): PastePoint {
  const maxX = Math.max(area.x, Math.floor(right(area) - size.width));
  const maxY = Math.max(area.y, Math.floor(bottom(area) - size.height));
  return {
    x: clamp(wanted.x, Math.ceil(area.x), maxX),
    y: clamp(wanted.y, Math.ceil(area.y), maxY),
  };
}

/** The place of a block beside a marking, and what the placement depends on. */
export interface BesideInput {
  /** The box's size. */
  readonly size: PasteSize;
  /** The target marking's rectangle, in the units of its space. */
  readonly target: Rect;
  /** The target's siblings, and on the canvas the page's containers: what the block must not overlap (the target too). */
  readonly obstacles: readonly Rect[];
  /** The target's parent's rectangle, the container's pixels, or `null` on the unbounded canvas. */
  readonly area: Rect | null;
  /** In a container's space the block is clamped inside the area with no free spot; on the canvas it leaves the area. */
  readonly inContainer: boolean;
}

/**
 * Beside a marking: B's left edge at the target's right edge + `PASTE_GAP`, tops aligned. When that spot overlaps a
 * sibling (on the canvas, a container too) or leaves the area, B goes to the nearest free spot in the area. With
 * none: in a container's space B is clamped inside the area; on the canvas B goes to the nearest free spot of the
 * unbounded canvas, so it leaves the parent's area rather than enter a screen.
 */
export function placeBeside(input: BesideInput): PastePoint {
  const { size, target, area } = input;
  const obstacles = [target, ...input.obstacles];
  const wanted = { x: Math.ceil(right(target) + PASTE_GAP), y: Math.round(target.y) };
  if (!isTaken(boxAt(size, wanted), obstacles, area)) return wanted;
  const inArea = freeSpot(size, wanted, obstacles, area);
  if (inArea !== null) return inArea;
  if (input.inContainer && area !== null) return clampedIn(size, wanted, area);
  return freeSpot(size, wanted, obstacles, null) ?? wanted;
}

/**
 * Inside an observation marking that contains others (`area`, its rectangle, in the units of its space; `obstacles`
 * its children and, on the canvas, the page's containers): B at the nearest free spot to B centered on `point` (when
 * the point is inside `area`) or on the area's center. With no free spot B is centered and clamped inside, and the
 * geometry decides who contains it. The box must fit (`fits`).
 */
export function placeInParent(
  size: PasteSize,
  point: PastePoint | null,
  area: Rect,
  obstacles: readonly Rect[],
): PastePoint {
  const wanted = frameWanted(size, point, area);
  return freeSpot(size, wanted, obstacles, area) ?? clampedIn(size, wanted, area);
}

/** B centered on `point` when it is inside `area`, otherwise on the area's center. */
function frameWanted(size: PasteSize, point: PastePoint | null, area: Rect): PastePoint {
  const inside =
    point !== null &&
    point.x >= area.x &&
    point.x <= right(area) &&
    point.y >= area.y &&
    point.y <= bottom(area);
  const center = inside
    ? point
    : { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  return centeredOn(size, center);
}

/**
 * Inside a canvas marking that contains others (stage #3249, decision 8): the nearest free spot to B centered on the
 * point (or on the area's center) that overlaps none of the `obstacles` and stays in `area`; `null` with no spot, and
 * the caller centers B on the point instead.
 */
export function placeInFrame(
  size: PasteSize,
  point: PastePoint | null,
  area: Rect,
  obstacles: readonly Rect[],
): PastePoint | null {
  return freeSpot(size, frameWanted(size, point, area), obstacles, area);
}

/** To the right of a container's footprint (or of a box) at `IMAGE_GAP`, tops aligned: where a canvas copy lands beside it. */
export function placeRightOf(footprint: Rect): PastePoint {
  return { x: Math.ceil(right(footprint) + IMAGE_GAP), y: Math.round(footprint.y) };
}

/**
 * The shift that takes a canvas block's clearance box (its containers and its non-floating canvas markings) off the
 * page's containers (decision 8): none when it overlaps none, otherwise to the nearest free spot of the canvas, whole
 * units, `IMAGE_GAP` away from every container.
 */
export function clearOfContainers(
  box: Rect | null,
  containers: readonly Rect[],
): PastePoint {
  if (box === null || !containers.some((c) => rectsOverlap(box, c)))
    return { x: 0, y: 0 };
  const spot = nearestFreeSpotIn(containers, box.width, box.height, box, null, IMAGE_GAP);
  return spot === null
    ? { x: 0, y: 0 }
    : { x: Math.round(spot.x - box.x), y: Math.round(spot.y - box.y) };
}

/**
 * Inside a slot of a materialized marking: the layout places the roots afterwards, so this is only their provisional
 * place at the slot's end, beside the slot's last child (`last`, or the host's corner when the slot is empty), kept
 * inside the `host` rectangle, else inside `bounds` (the container's pixels, `null` on the canvas) so the paste never
 * leaves its space.
 */
export function placeInSlot(
  size: PasteSize,
  last: Rect | null,
  host: Rect,
  bounds: Rect | null,
): PastePoint {
  const wanted =
    last === null
      ? { x: Math.ceil(host.x), y: Math.ceil(host.y) }
      : { x: Math.ceil(right(last) + PASTE_GAP), y: Math.round(last.y) };
  if (fits(size, host)) return clampedIn(size, wanted, host);
  return bounds !== null && fits(size, bounds) ? clampedIn(size, wanted, bounds) : wanted;
}
