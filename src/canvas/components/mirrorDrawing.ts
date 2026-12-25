// Mirror drawing (stage #5513, decision 21 (a)): one shape per mirror repaints the mounted nodes of the
// original's drawings at the mirror's placement, so a mirrored marking costs no node of its own. The
// nodes stay in the original's group; `ComponentLayerRenderer` mounts and shows them when they are on
// screen at the original or at any of its mirrors. Without mirrors nothing here runs.
import type { SceneCanvas } from 'konva/lib/Canvas';
import type { SceneContext } from 'konva/lib/Context';
import Konva from 'konva/lib/Core';
import { Shape } from 'konva/lib/Shape';
import type { Placement } from '../../model';
import type { LayerDrawing } from './componentLayer';

/** Mirror containers: mirror id → original id. */
export type Mirrors = ReadonlyMap<string, string>;

/** Where one space appears. */
export interface SpaceViews {
  /** Whether the space itself is on the canvas (`false`: an original on another page). */
  readonly own: boolean;
  /** Placements of its mirrors on the canvas. */
  readonly mirrors: readonly Placement[];
}

/** Position and scale of a screen-pixel drawing's node at one image scale. */
export interface ScreenBox {
  readonly x: number;
  readonly y: number;
  readonly k: number;
}

/** What the painter reads from the component layer, as of its last frame. */
export interface MirrorHost {
  space(
    containerId: string,
  ): { list: readonly LayerDrawing[]; placement: Placement } | undefined;
  nodes(markingId: string): { node: Konva.Group; overlay?: Konva.Group } | undefined;
  /** Whether the drawing's box is on screen at `placement`. */
  shows(drawing: LayerDrawing, placement: Placement): boolean;
  /** `null` for a drawing that is not in screen pixels. */
  screenBox(drawing: LayerDrawing, imageScale: number): ScreenBox | null;
  /** A shape in the drag group changed. */
  markDrag(): void;
}

const NO_MIRRORS: Mirrors = new Map();
const PLAIN: SpaceViews = { own: true, mirrors: [] };

/** Positions a group or a mirror's shape; `true` if anything changed. */
export function placeNode(node: Konva.Node, { x, y, scale }: Placement): boolean {
  if (node.x() === x && node.y() === y && node.scaleX() === scale) return false;
  node.position({ x, y });
  node.scale({ x: scale, y: scale });
  return true;
}

/** Hides or shows the node; `true` if it changed. */
export function showNode(node: Konva.Node, show: boolean): boolean {
  if (node.visible() === show) return false;
  node.visible(show);
  return true;
}

export class MirrorDrawing {
  private mirrors: Mirrors = NO_MIRRORS;
  private originals: ReadonlyMap<string, readonly string[]> = new Map();
  private placements: ReadonlyMap<string, Placement> = new Map();
  private views = new Map<string, SpaceViews>();
  private readonly shapes = new Map<string, Konva.Shape>();
  private dragIds: ReadonlySet<string> | null = null;
  private dragTarget: Konva.Container | null = null;

  constructor(
    private readonly parent: Konva.Group | Konva.Layer,
    private readonly host: MirrorHost,
  ) {}

  /** The mirrors from the next frame on. The same map object is read once. */
  set(mirrors: Mirrors): void {
    if (mirrors === this.mirrors) return;
    this.mirrors = mirrors;
    this.originals = byOriginal(mirrors);
  }

  /** Whether there is any mirror. */
  get active(): boolean {
    return this.mirrors.size > 0;
  }

  /** The mirrors whose shape stays in the drag group `target` from the next frame on. */
  setDragged(ids: ReadonlySet<string> | null, target: Konva.Container): void {
    this.dragIds = ids;
    this.dragTarget = target;
  }

  /**
   * Starts a frame. Returns the placements of its spaces: the given ones, plus, for each original that
   * is not on the canvas but has a mirror there, a reference placement for its hidden group.
   */
  resolve(placements: ReadonlyMap<string, Placement>): ReadonlyMap<string, Placement> {
    this.placements = placements;
    this.views = new Map();
    let resolved: Map<string, Placement> | null = null;
    for (const [originalId, mirrorIds] of this.originals) {
      const mirrors = mirrorIds.flatMap((id) => placements.get(id) ?? []);
      const [first] = mirrors;
      if (!first) continue;
      const own = placements.has(originalId);
      this.views.set(originalId, { own, mirrors });
      if (!own) (resolved ??= new Map(placements)).set(originalId, first);
    }
    return resolved ?? placements;
  }

  /** Where a space of the frame appears (the canvas and a space without a mirror: only itself). */
  viewsOf(containerId: string | null): SpaceViews {
    return (containerId === null ? undefined : this.views.get(containerId)) ?? PLAIN;
  }

  /**
   * Creates, places, shows and destroys the shapes after the spaces; `true` if the parent's layer
   * changed (what changes in the drag group goes to `markDrag`).
   */
  sync(): boolean {
    if (this.mirrors.size === 0 && this.shapes.size === 0) return false;
    let changed = false;
    const used = new Set<string>();
    for (const [mirrorId, originalId] of this.mirrors) {
      const source = this.host.space(originalId);
      const placement = this.placements.get(mirrorId);
      if (!source || !placement) continue;
      used.add(mirrorId);
      if (this.syncShape(mirrorId, originalId, source.list, placement)) changed = true;
    }
    for (const [mirrorId, shape] of this.shapes) {
      if (used.has(mirrorId)) continue;
      if (this.report(shape)) changed = true;
      shape.destroy();
      this.shapes.delete(mirrorId);
    }
    return changed;
  }

  destroy(): void {
    for (const shape of this.shapes.values()) shape.destroy();
    this.shapes.clear();
  }

  private syncShape(
    mirrorId: string,
    originalId: string,
    list: readonly LayerDrawing[],
    placement: Placement,
  ): boolean {
    const home = this.homeOf(mirrorId);
    const existing = this.shapes.get(mirrorId);
    const shape = existing ?? this.createShape(mirrorId, home);
    // Leaves one layer and enters the other: both are redrawn.
    const moved = shape.getParent() !== home;
    if (moved) enter(shape, home);
    const repointed = shape.getAttr('originalId') !== originalId;
    if (repointed) shape.setAttr('originalId', originalId);
    const placed = this.put(shape, list, placement);
    if (moved) {
      this.host.markDrag();
      return true;
    }
    const touched = existing === undefined || repointed || placed;
    return touched && this.report(shape);
  }

  /** The drag group for a dragged mirror, otherwise the layer. */
  private homeOf(mirrorId: string): Konva.Container {
    return this.dragTarget && this.dragIds?.has(mirrorId) ? this.dragTarget : this.parent;
  }

  /** Places and shows the shape; `true` if either changed. */
  private put(
    shape: Konva.Shape,
    list: readonly LayerDrawing[],
    placement: Placement,
  ): boolean {
    const placed = placeNode(shape, placement);
    const on = list.some((drawing) => this.host.shows(drawing, placement));
    return showNode(shape, on) || placed;
  }

  /** Reports a change of the shape; `true` if it is one of the parent's layer. */
  private report(shape: Konva.Shape): boolean {
    if (shape.getParent() === this.parent) return true;
    this.host.markDrag();
    return false;
  }

  private createShape(mirrorId: string, home: Konva.Container): Konva.Shape {
    const shape = new Shape({
      listening: false,
      name: 'component-layer-mirror',
      sceneFunc: (context) => this.paint(mirrorId, context),
    });
    enter(shape, home);
    this.shapes.set(mirrorId, shape);
    return shape;
  }

  /** The original's bases in drawing order, then its overlays, as in its own group. */
  private paint(mirrorId: string, context: Konva.Context): void {
    const originalId = this.mirrors.get(mirrorId);
    const source = originalId === undefined ? undefined : this.host.space(originalId);
    const at = this.placements.get(mirrorId);
    if (!source || !at) return;
    const scales = [source.placement.scale, at.scale] as const;
    const entries = source.list.flatMap((drawing) => {
      const nodes = this.host.shows(drawing, at)
        ? this.host.nodes(drawing.markingId)
        : undefined;
      return nodes ? [{ drawing, ...nodes }] : [];
    });
    for (const { drawing, node } of entries) {
      this.paintNode(context, drawing, node, scales);
    }
    for (const { drawing, overlay } of entries) {
      if (overlay) this.paintNode(context, drawing, overlay, scales);
    }
  }

  /**
   * Draws one node with the mirror's transform in place of its group's (`drawScene` relative to the
   * group). A screen-pixel node sits for the original's scale: it is moved to the mirror's.
   */
  private paintNode(
    context: Konva.Context,
    drawing: LayerDrawing,
    node: Konva.Group,
    [from, to]: readonly [number, number],
  ): void {
    const parent = node.getParent();
    if (!parent) return;
    // The layer's scene canvas: a custom scene function only ever paints a scene.
    const canvas = context.getCanvas() as SceneCanvas;
    const own = from === to ? null : this.host.screenBox(drawing, from);
    const wanted = own && this.host.screenBox(drawing, to);
    if (!own || !wanted) {
      // The same scale needs nothing; a screen-pixel node ends up at its original's scale.
      withShadowScale(canvas, to / from, () => node.drawScene(canvas, parent));
      return;
    }
    const ratio = wanted.k / own.k;
    context.save();
    context.translate(wanted.x - own.x * ratio, wanted.y - own.y * ratio);
    context.scale(ratio, ratio);
    node.drawScene(canvas, parent);
    context.restore();
  }
}

/**
 * Konva casts its own shadows at the node's scale, which is the original's, whatever transform is in
 * force: rescales them by `factor` while `draw` runs. The other shadows read the context's transform.
 */
function withShadowScale(canvas: SceneCanvas, factor: number, draw: () => void): void {
  if (factor === 1) {
    draw();
    return;
  }
  const context = canvas.getContext() as SceneContext;
  const own = Object.getPrototypeOf(context) as SceneContext;
  context._applyShadow = (shape: Konva.Shape) => {
    own._applyShadow.call(context, shape);
    const native = context._context;
    native.shadowBlur *= factor;
    native.shadowOffsetX *= factor;
    native.shadowOffsetY *= factor;
  };
  try {
    draw();
  } finally {
    Reflect.deleteProperty(context, '_applyShadow');
  }
}

/** Puts the shape below every space group of `home`: the mirror's own drawings stay above it. */
function enter(shape: Konva.Shape, home: Konva.Container): void {
  if (shape.getParent()) shape.moveTo(home);
  else home.add(shape);
  shape.moveToBottom();
}

/** The mirrors of each original. */
function byOriginal(mirrors: Mirrors): Map<string, string[]> {
  const originals = new Map<string, string[]>();
  for (const [mirrorId, originalId] of mirrors) {
    const list = originals.get(originalId);
    if (list) list.push(mirrorId);
    else originals.set(originalId, [mirrorId]);
  }
  return originals;
}
