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

/** The colors of the format that paint nothing. */
const NO_PAINT = /^(none|transparent)$/i;

/** What a walk through one scene found. */
interface SceneWalk {
  readonly layers: Layer[];
  /** The opacity of the stop node and its ancestors (the incoming `outer` times theirs). */
  opacity: number;
  /** The stop node, or one of its ancestors (or an outer scene), has a blend mode other than `normal`. */
  blended: boolean;
}

export interface Point {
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
    const layer = solidLayer(paint.color, paintOpacity * chain, blended);
    if (layer !== undefined) out.push(layer);
  }
  return out;
}

/**
 * The layer of one solid color: nothing for `none`, `transparent` and a clear color; unknown for a color the reader
 * does not understand or under a blend mode; else the color with its alpha times `opacity`.
 */
function solidLayer(color: string, opacity: number, blended: boolean): Layer | undefined {
  const rgba = rgbaOf(color);
  if (rgba === undefined) return NO_PAINT.test(color.trim()) ? undefined : UNKNOWN;
  if (rgba.a <= 0) return undefined;
  return blended ? UNKNOWN : { solid: { ...rgba, a: rgba.a * opacity } };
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
  /** An ancestor frame clips the children and leaves the point outside: nothing under it paints at the point. */
  readonly clipped: boolean;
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
  const blended = up.blended || blends(node);
  if (s.isStop(node)) {
    s.result.opacity = chain;
    s.result.blended = blended;
    return true;
  }
  if (!up.clipped && covers(node, at, s.point))
    s.result.layers.push(...fillLayers(node, chain, blended));
  if (!hasChildren(node)) return false;
  const clipped = up.clipped || clipsAway(node, at, s.point);
  return node.children.some((child) =>
    visit(child, originOf(child, at), { chain, blended, clipped }, s),
  );
}

/**
 * The layers under `point` in one scene, in paint order, up to the node `isStop` picks (the text, or the slot that
 * holds the child). `outer` is the opacity that reaches the scene from the markings around it and `blended` says one
 * of them has a blend mode other than `normal`. A frame that clips the point away hides what is inside it, but the
 * walk goes on through it so the stop node's opacity is still read.
 */
function walkScene(
  drawing: ComponentDrawing,
  point: Point,
  isStop: (node: SceneNode) => boolean,
  outer: number,
  blended: boolean,
): SceneWalk {
  const result: SceneWalk = { layers: [], opacity: outer, blended };
  visit(
    drawing.root,
    rootOrigin(drawing),
    { chain: outer, blended, clipped: false },
    { point, isStop, result },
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

/** What a reader needs of the thing it looks under: the box whose center it reads, and the node that stops the walk. */
export type BackdropTarget = Pick<DrawnText, 'box' | 'nodeId'>;

/**
 * What is painted under `point` for a marking and the opacity that reaches it: the container's background, then each
 * ancestor's scene up to the slot that holds the child, then, when `stopNode` is given, the marking's own scene up to
 * that node. A child that no slot holds (`slotOf` gives `null` or nothing) sees the whole scene of its parent.
 */
function readAt(
  src: BackdropSources,
  base: Layer,
  markingId: string,
  point: Point,
  stopNode: string | undefined,
): BackdropRead {
  const layers: Layer[] = [base];
  let outer = 1;
  let blended = false;
  const chain = [...ancestorsOf(src, markingId), markingId];
  for (let i = 0; i < chain.length - 1; i++) {
    const parent = src.drawings.get(chain[i]!)!;
    const slot = isSlotOf(parent.slotOf.get(chain[i + 1]!));
    const walk = walkScene(parent, point, slot, outer, blended);
    layers.push(...walk.layers);
    outer = walk.opacity;
    blended = walk.blended;
  }
  const own = src.drawings.get(markingId);
  if (own !== undefined && stopNode !== undefined) {
    const walk = walkScene(own, point, (node) => node.id === stopNode, outer, blended);
    layers.push(...walk.layers);
    outer = walk.opacity;
    blended = walk.blended;
  }
  // A shape drawn with a blend mode mixes with what is under it: the audit cannot tell what it looks like.
  return { backdrop: blended ? { known: false } : resolveLayers(layers), opacity: outer };
}

/**
 * The reader of a container: for a text of a marking, what is painted under the center of its box and the opacity
 * that reaches it. The ancestors' scenes are read up to the slot that holds the child; a child that no slot holds
 * (`slotOf` gives `null` or nothing) sees the whole scene of its parent.
 */
export function backdropReader(
  src: BackdropSources,
): (markingId: string, text: BackdropTarget) => BackdropRead {
  const base = baseLayer(src.containerBackground);
  return (markingId, text) =>
    readAt(
      src,
      base,
      markingId,
      { x: text.box.x + text.box.width / 2, y: text.box.y + text.box.height / 2 },
      text.nodeId,
    );
}

/**
 * The reader of the outer backdrop (decision 15 of #3637): what is painted under a point of a marking in the scenes
 * that hold it, starting at its parent (the marking's own scene is not read). The container's background comes under
 * them. The opacity is the one that reaches the marking from them.
 */
export function outerBackdropReader(
  src: BackdropSources,
): (markingId: string, point: Point) => BackdropRead {
  const base = baseLayer(src.containerBackground);
  return (markingId, point) => readAt(src, base, markingId, point, undefined);
}
