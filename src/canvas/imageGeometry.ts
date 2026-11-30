// Hit-test and proportional resizing of images, in canvas units.
// Pure functions, tested in `tests/canvas/`.
import {
  boundingBox,
  imageCanvasRect,
  type Marking,
  type Placement,
  type ProjectContainer,
  type Rect,
} from '../model';
import type { Point } from './viewport';

export type Corner = 'nw' | 'ne' | 'sw' | 'se';
export const CORNERS: readonly Corner[] = ['nw', 'ne', 'sw', 'se'];

/**
 * An edge handle (stage #3136, MZ4): the middle of one side of a marking. A materialized marking shows the edges of
 * the axes whose size is a number field (decision 19); a handle is a corner or an edge.
 */
export type Edge = 'n' | 'e' | 's' | 'w';
export const EDGES: readonly Edge[] = ['n', 'e', 's', 'w'];
export type Handle = Corner | Edge;

/** Smallest longer side of a resized image, in canvas units. */
export const MIN_IMAGE_CANVAS_SIZE = 50;

export function pointInRect(p: Point, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

export function cornerPoint(r: Rect, corner: Corner): Point {
  return {
    x: corner === 'nw' || corner === 'sw' ? r.x : r.x + r.width,
    y: corner === 'nw' || corner === 'ne' ? r.y : r.y + r.height,
  };
}

/** Middle of the `edge` side of the rectangle. */
export function edgePoint(r: Rect, edge: Edge): Point {
  switch (edge) {
    case 'n':
      return { x: r.x + r.width / 2, y: r.y };
    case 's':
      return { x: r.x + r.width / 2, y: r.y + r.height };
    case 'w':
      return { x: r.x, y: r.y + r.height / 2 };
    case 'e':
      return { x: r.x + r.width, y: r.y + r.height / 2 };
  }
}

function opposite(corner: Corner): Corner {
  const map: Record<Corner, Corner> = { nw: 'se', ne: 'sw', sw: 'ne', se: 'nw' };
  return map[corner];
}

/** Image under the point (the last in the list, which is drawn on top). */
export function imageAt(
  images: readonly ProjectContainer[],
  p: Point,
): ProjectContainer | null {
  for (let i = images.length - 1; i >= 0; i--) {
    const image = images[i];
    if (image && pointInRect(p, imageCanvasRect(image, image.placement))) return image;
  }
  return null;
}

/**
 * Container whose label (the name above it, `titles` in canvas coordinates) is under the point.
 * Walks in reverse drawing order: the body of a container drawn on top covers the
 * label of those below.
 */
export function containerTitleAt(
  containers: readonly ProjectContainer[],
  titles: ReadonlyMap<string, Rect>,
  p: Point,
): ProjectContainer | null {
  for (let i = containers.length - 1; i >= 0; i--) {
    const container = containers[i];
    if (!container) continue;
    if (pointInRect(p, imageCanvasRect(container, container.placement))) return null;
    const title = titles.get(container.id);
    if (title && pointInRect(p, title)) return container;
  }
  return null;
}

/** Corner of `rect` within `radius` (canvas) of the point; the closest wins. */
export function cornerAt(rect: Rect, p: Point, radius: number): Corner | null {
  let best: Corner | null = null;
  let bestDistance = Infinity;
  for (const corner of CORNERS) {
    const c = cornerPoint(rect, corner);
    const d = Math.max(Math.abs(c.x - p.x), Math.abs(c.y - p.y));
    if (d <= radius && d < bestDistance) {
      best = corner;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * Proportional resize by the `corner` corner: the opposite corner stays fixed
 * and the scale follows the pointer on the axis where it moved farthest.
 */
export function resizeFromCorner(
  image: Pick<ProjectContainer, 'width' | 'height'>,
  start: Placement,
  corner: Corner,
  pointer: Point,
  minSize = MIN_IMAGE_CANVAS_SIZE,
): Placement {
  const rect = imageCanvasRect(image, start);
  const anchor = cornerPoint(rect, opposite(corner));
  const signX = corner === 'ne' || corner === 'se' ? 1 : -1;
  const signY = corner === 'sw' || corner === 'se' ? 1 : -1;
  const dx = (pointer.x - anchor.x) * signX;
  const dy = (pointer.y - anchor.y) * signY;
  const minScale = minSize / Math.max(image.width, image.height);
  const scale = Math.max(minScale, dx / image.width, dy / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    x: signX > 0 ? anchor.x : anchor.x - width,
    y: signY > 0 ? anchor.y : anchor.y - height,
    scale,
  };
}

/**
 * Box that wraps everything that occupies the canvas: the images and the canvas markings (v13,
 * null `containerId`, floating ones included; their `rect` is already in canvas units).
 * `null` if there is nothing.
 */
export function imagesBounds(
  images: readonly ProjectContainer[],
  markings: readonly Pick<Marking, 'containerId' | 'rect'>[] = [],
): Rect | null {
  return boundingBox([
    ...images.map((i) => imageCanvasRect(i, i.placement)),
    ...markings.filter((m) => m.containerId === null).map((m) => m.rect),
  ]);
}
