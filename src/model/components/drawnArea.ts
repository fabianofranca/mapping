/**
 * The drawn area of a scene (CP5, decision 14 of #3300): the root's box grown by everything the
 * scene draws past it, in the root's parent space. Outer shadows (`blur + spread`, moved by the
 * offset), the outside part of strokes (all of `outside`, half of `center`, plus `offset`) and
 * unclipped children, recursively. A `clip` frame counts its `clipBox` (or its box) and not its
 * children; an invisible node counts for nothing. The extent helpers are the ones of the extended
 * clip (`clipBox.ts`). The result is rounded outward to whole units, so a raster of that size
 * never cuts a pixel the drawing touches.
 */
import { boxOfLocal, extentOf, grow, isotropic, union } from './clipBox';
import { type ClipBox, type SceneNode, hasChildren, isTransformed } from './scene';

/** What the node draws, in its own local space (origin at the top-left of its box). */
function localArea(node: SceneNode): ClipBox {
  const box: ClipBox = { x: 0, y: 0, width: node.width, height: node.height };
  if (node.type === 'frame' && node.clip)
    return node.clipBox ?? grow(box, extentOf(node));
  // A rotated node keeps the largest reach on every side: Konva paints the shadow offset in the
  // device's axes, so it does not turn with the node (the same rule as the extended clip).
  const own = extentOf(node);
  let area = grow(box, isTransformed(node) ? isotropic(own) : own);
  if (!hasChildren(node)) return area;
  for (const child of node.children) {
    if (child.visible) area = union(area, inParent(child, localArea(child)));
  }
  return area;
}

/** A region in the child's local space, taken to its parent's space. */
function inParent(child: SceneNode, local: ClipBox): ClipBox {
  // `scale: 0` is drawn by the plain `transform` (the renderer's rule), so it is not "transformed".
  if (child.scale !== 0 && isTransformed(child)) return boxOfLocal(child, local, 0, 0);
  return {
    x: local.x + child.transform[4],
    y: local.y + child.transform[5],
    width: local.width,
    height: local.height,
  };
}

/** The longest side an area may have: past it (a popover placed far away) the root's box stands in. */
export const MAX_DRAWN_SIDE = 4096;

/**
 * The box the scene of `root` draws, in whole units, in the space of the root's parent (the one
 * a rasterizer lays the root in). An area with a side past `MAX_DRAWN_SIDE` gives the root's own
 * box, so the raster stays inside the canvas limits of the browser.
 */
export function drawnArea(root: SceneNode): ClipBox {
  let area = inParent(root, localArea(root));
  if (area.width > MAX_DRAWN_SIDE || area.height > MAX_DRAWN_SIDE)
    area = inParent(root, { x: 0, y: 0, width: root.width, height: root.height });
  const x = Math.floor(area.x);
  const y = Math.floor(area.y);
  return {
    x,
    y,
    width: Math.ceil(area.x + area.width) - x,
    height: Math.ceil(area.y + area.height) - y,
  };
}
