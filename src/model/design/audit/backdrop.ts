import type { ComponentDrawing, ComponentDrawings } from '../../componentDrawings';
import { hasChildren, type CornerRadius, type SceneNode } from '../../components/scene';
import { compositeOver, rgbaOf, type Rgb, type Rgba } from './colorMath';
import { originOf, rootOrigin, type DrawnText, type Origin } from './texts';

// What is painted under a point of a drawing (stage #3587, decision 16): the solid fills under the center of a text's
// box, first in the text's own scene (the shapes drawn before it that cover the point), then in each ancestor
// marking's scene (the shapes before the slot that holds the child), then the container's background, composited
// bottom to top. A gradient, an image, a blend mode other than `normal` or the container's file image under the point,
// with nothing opaque above it, makes the backdrop unknown. Pure, no browser API.
//
// Only `frame`, `rect` and `ellipse` nodes count as shapes: a `path` or a `line` has no outline the audit can test the
// point against, so it is not read as a backdrop (an icon under a text is not a background).

/** The backdrop of a point: a color, or unknown. */
export type Backdrop =
  { readonly known: true; readonly color: Rgb } | { readonly known: false };

/** What `backdropReader` gives for a text. */
export interface BackdropRead {
  readonly backdrop: Backdrop;
  /**
   * The opacity that reaches the text: its own node's and its ancestors' in its scene, times the opacity of the slot
   * (and of the slot's ancestors) of every ancestor marking that holds it.
   */
  readonly opacity: number;
}

/** What the reader needs of a container. */
export interface BackdropSources {
  readonly drawings: ComponentDrawings;
  /** The marking that holds a marking (`parentId`), or `undefined`. */
  readonly parentOf: (markingId: string) => string | undefined;
  /** The container's background as `#rrggbb`, `null` when it is a file image (the backdrop under it is unknown). */
  readonly containerBackground: string | null;
}

/** One painted layer under a point: a solid color with its alpha already multiplied by the opacities, or unknown. */
type Layer = { readonly solid: Rgba } | { readonly solid?: undefined };

const UNKNOWN: Layer = {};

/** What a walk through one scene found. */
interface SceneWalk {
  readonly layers: Layer[];
  /** The opacity of the stop node and its ancestors (the incoming `outer` times theirs). */
  opacity: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** The four radii of a corner radius, top-left first, none above half the smaller side. */
function radiiOf(radius: CornerRadius, width: number, height: number): readonly number[] {
  const limit = Math.min(width, height) / 2;
  const four = typeof radius === 'number' ? [radius, radius, radius, radius] : radius;
  return four.map((r) => Math.min(Math.max(r, 0), limit));
}

/** The corners, top-left first, as which side of the box each one is on. */
const CORNERS = [
  { right: false, bottom: false },
  { right: true, bottom: false },
  { right: true, bottom: true },
  { right: false, bottom: true },
] as const;

/** Is the point in the square of a rounded corner but outside its arc? */
function cutByCorner(
  local: Point,
  width: number,
  height: number,
  radius: number,
  corner: (typeof CORNERS)[number],
): boolean {
  const dx = corner.right ? local.x - (width - radius) : radius - local.x;
  const dy = corner.bottom ? local.y - (height - radius) : radius - local.y;
  return radius > 0 && dx > 0 && dy > 0 && dx * dx + dy * dy > radius * radius;
}

/** Does a rounded box cover the point (`local` is the point in the box's own space)? */
function inRounded(
  local: Point,
  width: number,
  height: number,
  radius: CornerRadius,
): boolean {
  if (local.x < 0 || local.y < 0 || local.x > width || local.y > height) return false;
  const radii = radiiOf(radius, width, height);
  return !CORNERS.some((corner, i) =>
    cutByCorner(local, width, height, radii[i] ?? 0, corner),
  );
}

/** Does an ellipse inscribed in the box cover the point? */
function inEllipse(local: Point, width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  const nx = (local.x - width / 2) / (width / 2);
  const ny = (local.y - height / 2) / (height / 2);
  return nx * nx + ny * ny <= 1;
}

/** Does the shape node (at `at`) cover the point? Only frames, rects and ellipses are shapes. */
function covers(node: SceneNode, at: Origin, point: Point): boolean {
  const local = { x: point.x - at.x, y: point.y - at.y };
  switch (node.type) {
    case 'rect':
    case 'frame':
      return inRounded(local, node.width, node.height, node.cornerRadius);
    case 'ellipse':
      return inEllipse(local, node.width, node.height);
    default:
      return false;
  }
}

/** Does the point fall inside the node's own box (the clip of a frame)? */
function inBox(node: SceneNode, at: Origin, point: Point): boolean {
  const dx = point.x - at.x;
  const dy = point.y - at.y;
  return dx >= 0 && dy >= 0 && dx <= node.width && dy <= node.height;
}

/** The layers of a node's fills, bottom to top; a gradient, an image or a blend mode is an unknown layer. */
function fillLayers(node: SceneNode, chain: number, blended: boolean): Layer[] {
  const out: Layer[] = [];
  for (const paint of node.fills) {
    const paintOpacity = paint.opacity ?? 1;
    if (paintOpacity <= 0 || chain <= 0) continue;
    if (paint.type !== 'solid') {
      out.push(UNKNOWN);
      continue;
    }
    const rgba = rgbaOf(paint.color);
    if (rgba === undefined || rgba.a <= 0) continue;
    out.push(
      blended ? UNKNOWN : { solid: { ...rgba, a: rgba.a * paintOpacity * chain } },
    );
  }
  return out;
}

/** Does the node mix its shapes with what is under them (a blend mode other than `normal`)? */
function blends(node: SceneNode): boolean {
  return node.blendMode !== undefined && node.blendMode !== 'normal';
}

/** Does a frame that clips its children leave the point outside its box? */
function clipsAway(node: SceneNode, at: Origin, point: Point): boolean {
  return node.type === 'frame' && node.clip && !inBox(node, at, point);
}

/** What the walk carries from a node to its children. */
interface Inherited {
  readonly chain: number;
  readonly blended: boolean;
}

interface WalkState {
  readonly point: Point;
  readonly isStop: (node: SceneNode) => boolean;
  readonly result: SceneWalk;
}

/** Visits a node; `true` once the stop node has been reached (the walk ends there). */
function visit(node: SceneNode, at: Origin, up: Inherited, s: WalkState): boolean {
  if (!node.visible || node.opacity <= 0) return false;
  const chain = up.chain * node.opacity;
  if (s.isStop(node)) {
    s.result.opacity = chain;
    return true;
  }
  const blended = up.blended || blends(node);
  if (covers(node, at, s.point))
    s.result.layers.push(...fillLayers(node, chain, blended));
  if (!hasChildren(node) || clipsAway(node, at, s.point)) return false;
  return node.children.some((child) =>
    visit(child, originOf(child, at), { chain, blended }, s),
  );
}

/**
 * The layers under `point` in one scene, in paint order, up to the node `isStop` picks (the text, or the slot that
 * holds the child). `outer` is the opacity that reaches the scene from the markings around it.
 */
function walkScene(
  drawing: ComponentDrawing,
  point: Point,
  isStop: (node: SceneNode) => boolean,
  outer: number,
): SceneWalk {
  const result: SceneWalk = { layers: [], opacity: outer };
  visit(
    drawing.root,
    rootOrigin(drawing),
    { chain: outer, blended: false },
    {
      point,
      isStop,
      result,
    },
  );
  return result;
}

/** The backdrop of a stack of layers, bottom first: from the top down to the first opaque layer. */
function resolveLayers(layers: readonly Layer[]): Backdrop {
  const above: Rgba[] = [];
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i]!;
    if (layer.solid === undefined) return { known: false };
    if (layer.solid.a >= 1) {
      let color: Rgb = { r: layer.solid.r, g: layer.solid.g, b: layer.solid.b };
      for (let j = above.length - 1; j >= 0; j--) color = compositeOver(above[j]!, color);
      return { known: true, color };
    }
    above.push(layer.solid);
  }
  return { known: false };
}

/** The markings around a marking that have a drawing, outermost first. */
function ancestorsOf(src: BackdropSources, markingId: string): string[] {
  const chain: string[] = [];
  for (
    let id = src.parentOf(markingId);
    id !== undefined && src.drawings.has(id) && !chain.includes(id);
    id = src.parentOf(id)
  ) {
    chain.unshift(id);
  }
  return chain;
}

/** Is the node the slot (by its key) that the child sits in? */
function isSlotOf(slot: string | null | undefined): (node: SceneNode) => boolean {
  return (node) =>
    slot !== null &&
    slot !== undefined &&
    node.type === 'unknown' &&
    node.sourceType === 'slot' &&
    (node.slotId ?? '') === slot;
}

/** The base layer: the container's background color, or unknown for a file image. */
function baseLayer(background: string | null): Layer {
  const rgba = background === null ? undefined : rgbaOf(background);
  return rgba === undefined ? UNKNOWN : { solid: { ...rgba, a: 1 } };
}

/**
 * The reader of a container: for a text of a marking, what is painted under the center of its box and the opacity
 * that reaches it. The ancestors' scenes are read up to the slot that holds the child; a child that no slot holds
 * (`slotOf` gives `null` or nothing) sees the whole scene of its parent.
 */
export function backdropReader(
  src: BackdropSources,
): (markingId: string, text: DrawnText) => BackdropRead {
  const base = baseLayer(src.containerBackground);
  return (markingId, text) => {
    const point = {
      x: text.box.x + text.box.width / 2,
      y: text.box.y + text.box.height / 2,
    };
    const layers: Layer[] = [base];
    let outer = 1;
    const chain = [...ancestorsOf(src, markingId), markingId];
    for (let i = 0; i < chain.length - 1; i++) {
      const child = chain[i + 1]!;
      const parent = src.drawings.get(chain[i]!)!;
      const walk = walkScene(parent, point, isSlotOf(parent.slotOf.get(child)), outer);
      layers.push(...walk.layers);
      outer = walk.opacity;
    }
    const own = src.drawings.get(markingId);
    if (own === undefined) return { backdrop: resolveLayers(layers), opacity: outer };
    const walk = walkScene(own, point, (node) => node.id === text.nodeId, outer);
    layers.push(...walk.layers);
    return { backdrop: resolveLayers(layers), opacity: walk.opacity };
  };
}
