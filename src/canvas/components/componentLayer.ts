// The canvas components layer: the drawing of each marking that has a component.
// Imperative Konva (like the other renderers in `src/canvas/`); the drawing itself comes ready
// from the model (scene instantiated in the marking's box, in image pixels).
import Konva from 'konva/lib/Core';
import { IDENTITY_PLACEMENT, type Placement, type Rect } from '../../model';
import type { ScreenAnchor } from '../../model/components/componentFormat';
import type { ClipShape } from '../../model/componentDrawings';
import type { CornerRadius, FrameNode } from '../../model/components/scene';
import { personPhotoKey, type PersonPhotoResolver } from './mentionAvatar';
import {
  MirrorDrawing,
  type Mirrors,
  placeNode,
  type ScreenBox,
  showNode,
  type SpaceViews,
} from './mirrorDrawing';
import {
  type PackageImageResult,
  type RemoteImageResult,
  type RenderPalette,
  type RenderOptions,
  renderScene,
} from './renderScene';

/** What the renderer draws for each marking (the model's `ComponentDrawing` has this shape). */
export interface LayerDrawing {
  readonly markingId: string;
  /** The marking's container; `null` = canvas marking (identity `placement` space). */
  readonly containerId: string | null;
  /** Scene instantiated in the marking's rectangle, in image pixels. */
  readonly root: FrameNode;
  /** The specialization the component belongs to: it names the package images the scene cites. */
  readonly specId?: string;
  /**
   * Drawing in screen pixels: `root` measures the component's `size` at the origin and is anchored at
   * `anchor` in the marking's `rect` (space pixels), with a fixed size at any zoom.
   */
  readonly screen?: { readonly anchor: ScreenAnchor; readonly rect: Rect };
  /**
   * Child of a slot with `clip` (v4): the parent slot's box, in the space of `root.transform`. The
   * drawing only shows inside it. The screen-pixel drawing ignores the clip.
   */
  readonly clip?: Rect;
  /**
   * Rounded boxes that also cut the drawing (same space as `clip`; only when some radius is above
   * 0): it shows inside `clip` and inside every shape. The screen-pixel drawing ignores them.
   */
  readonly clipShape?: readonly ClipShape[];
  /**
   * The marking is in a slot hidden by `visible` (or under one that is): it is not drawn, but keeps its outline
   * and stays selectable, since the marking itself is not hidden (#1978).
   */
  readonly hidden?: true;
}

/** Fraction (of the width and height) of each anchor's point. */
const ANCHOR_FRACTION: Record<ScreenAnchor, readonly [number, number]> = {
  'top-left': [0, 0],
  top: [0.5, 0],
  'top-right': [1, 0],
  left: [0, 0.5],
  center: [0.5, 0.5],
  right: [1, 0.5],
  'bottom-left': [0, 1],
  bottom: [0.5, 1],
  'bottom-right': [1, 1],
};

export interface ComponentLayerOptions {
  /** Colors of the image placeholder and of the unknown node (they come from the theme tokens). */
  readonly placeholder?: Partial<RenderPalette>;
  /** An embedded image (`data:`) finished loading: the caller asks for a frame. */
  readonly onImageLoaded?: () => void;
  /** Around each embedded image load (`begin`/`end`, loaded or failed); see `renderScene`. */
  readonly embeddedLoad?: { readonly begin: () => void; readonly end: () => void };
  /** Resolves the URL of the component's `image` node (app gates + loader); see `renderScene`. */
  readonly remoteImage?: (url: string) => RemoteImageResult;
  /** Resolves a package image `(specId, asset)` (the library's bytes, decoded); see `renderScene`. */
  readonly packageImage?: (specId: string, asset: string) => PackageImageResult;
  /** Resolves the photo of a mention chip's person by profile id; see `renderScene`. */
  readonly personPhoto?: PersonPhotoResolver;
  /**
   * The layer will be read back as pixels (the image export): an `opaque` remote image (loaded without CORS,
   * which taints the canvas) is drawn as the placeholder. Default `false`: the canvas draws it.
   */
  readonly pixelSafe?: boolean;
}

interface Mounted {
  readonly drawing: LayerDrawing;
  readonly node: Konva.Group;
  /**
   * The drawing's `overlay` nodes (format 4), drawn in a second pass above every drawing of the space: a sibling of
   * `node` that follows it everywhere (mount, hide, drag, redraw) and is absent when nothing is flagged.
   */
  readonly overlay?: Konva.Group | undefined;
  /** Remote URLs the drawing uses (to redo only it when the image changes). */
  readonly imageUrls: readonly string[];
  /** Keys of the package images the drawing uses (to redo only it when one finishes decoding). */
  readonly packageKeys: readonly string[];
  /** How many images (`Konva.Image`) the drawing actually has (the placeholder does not count). */
  readonly images: number;
  /** How many mention chips the drawing has, and how many of them show a photo (stage #4537, C3). */
  readonly chips: number;
  readonly chipPhotos: number;
}

type Parent = Konva.Group | Konva.Layer;

/** Which group `place` touched: the image's (the usual layer) or the drag one. */
const TOUCHED_GROUP = 1;
const TOUCHED_DRAG = 2;

/** A drawing that a gesture moves: in view, and not in its space's group. */
const DRAGGED = { own: false, on: true } as const;

/**
 * Draws the component drawings inside a Konva group (or layer). Each space has its own
 * group, positioned by its `placement` (image pixels → canvas; the canvas, with a null
 * `containerId`, uses the identity); inside it, one node per marking. It does not listen to events
 * (`listening: false`) and does not clip the content.
 */
export class ComponentLayerRenderer {
  private readonly imageGroups = new Map<string | null, Konva.Group>();
  private readonly mounted = new Map<string, Mounted>();
  /** The markings whose drawing moves in a gesture and the group they stay in until released (decisions 5 and 6). */
  private dragIds: ReadonlySet<string> | null = null;
  private dragTarget: Konva.Container | null = null;
  /**
   * One group per container in the drag group, with the same position and scale as the image's group: the
   * drawing that moves stays in it, and the image's group (which the drawing from outside keeps using) is
   * not touched.
   */
  private readonly dragGroups = new Map<string | null, Konva.Group>();
  private dragChanged = false;
  /** Stage zoom: the screen-pixel drawing shrinks by it (and by the image scale). */
  private zoom = 1;
  private placements: ReadonlyMap<string, Placement> = new Map();
  /** The spaces of the last `render`, with all the drawings that appear (mounted or yet to mount). */
  private readonly spaces = new Map<
    string | null,
    { list: readonly LayerDrawing[]; placement: Placement }
  >();
  /** The view of the last `render` or `reveal`, for what the mirrors show. */
  private view: { area: Rect | null; zoom: number } = { area: null, zoom: 1 };
  private readonly mirrorDrawing: MirrorDrawing;

  constructor(
    private readonly parent: Parent,
    private readonly options: ComponentLayerOptions = {},
  ) {
    this.mirrorDrawing = new MirrorDrawing(parent, {
      space: (containerId) => this.spaces.get(containerId),
      nodes: (markingId) => this.mounted.get(markingId),
      shows: (drawing, placement) =>
        onScreen(drawing, placement, this.view.zoom, this.view.area),
      screenBox: (drawing, imageScale) => screenBox(drawing, imageScale, this.zoom),
      markDrag: () => (this.dragChanged = true),
    });
  }

  /**
   * The mirror containers (mirror id → original id), from the next `render` on: each repaints its
   * original's drawings (`mirrorDrawing.ts`).
   */
  setMirrors(mirrors: Mirrors): void {
    this.mirrorDrawing.set(mirrors);
  }

  /**
   * How many drawings appear in the last frame, mounted or not (published on the container for the
   * e2e tests and the scripts: it does not depend on where the view is).
   */
  get size(): number {
    let total = 0;
    for (const { list } of this.spaces.values()) total += list.length;
    return total;
  }

  /** How many drawings are actually mounted (`renderScene`): only the ones that have been on screen. */
  get mountedCount(): number {
    return this.mounted.size;
  }

  /** How many images are actually drawn in the components (e2e test hook). */
  get imageCount(): number {
    let total = 0;
    for (const entry of this.mounted.values()) total += entry.images;
    return total;
  }

  /** How many mention chips the mounted drawings have (e2e test hook, `data-mention-chips`). */
  get mentionChipCount(): number {
    let total = 0;
    for (const entry of this.mounted.values()) total += entry.chips;
    return total;
  }

  /** How many of those chips show a photo (`data-mention-photos`). */
  get mentionPhotoCount(): number {
    let total = 0;
    for (const entry of this.mounted.values()) total += entry.chipPhotos;
    return total;
  }

  /**
   * Takes the drawings of the markings in `ids` to the drag group on the next `render` (the nodes are
   * the same, moved with `moveTo`, never redone), or returns them to the image group with `null`.
   * The shapes of the dragged mirrors (`containerIds`) go to the drag group too.
   */
  setDragged(
    ids: ReadonlySet<string> | null,
    target: Konva.Container,
    containerIds: ReadonlySet<string> | null = null,
  ): void {
    this.mirrorDrawing.setDragged(containerIds, target);
    this.dragIds = ids && ids.size > 0 ? ids : null;
    this.dragTarget = target;
  }

  /** `true` if any drawing in the drag group changed since the last call (and resets). */
  takeDragChanged(): boolean {
    const changed = this.dragChanged;
    this.dragChanged = false;
    return changed;
  }

  /**
   * Draws the drawings in `drawings` (the Map order is the drawing order, bottom to top)
   * that pass `visible` and whose image has a `placement`. Diff by identity: only the drawing
   * whose object changed is redone (`renderScene`); what disappeared is destroyed; the order is redone only
   * when it changes. Returns `true` if anything changed (created, redone, removed, moved or reordered).
   * `zoom` (default: the last) is the stage scale, for the screen-pixel drawings.
   */
  render(
    drawings: ReadonlyMap<string, LayerDrawing>,
    visible: (drawing: LayerDrawing) => boolean,
    placements: ReadonlyMap<string, Placement>,
    zoom: number = this.zoom,
    area: Rect | null = null,
  ): boolean {
    this.zoom = zoom;
    this.view = { area, zoom };
    const resolved = this.mirrorDrawing.resolve(placements);
    this.placements = resolved;
    this.spaces.clear();
    const wanted = wantedBySpace(drawings, visible, resolved);
    let changed = this.prune(wanted);
    const usedDragGroups = new Set<string | null>();
    for (const [containerId, list] of wanted) {
      const placement = placementOf(resolved, containerId);
      if (!placement) continue;
      if (this.renderSpace(containerId, list, placement, area, usedDragGroups))
        changed = true;
    }
    if (this.dropDragGroups(usedDragGroups)) this.dragChanged = true;
    if (this.mirrorDrawing.sync()) changed = true;
    return changed;
  }

  /** Removes what is no longer in the list (or switched image); `true` if it destroyed anything. */
  private prune(wanted: ReadonlyMap<string | null, readonly LayerDrawing[]>): boolean {
    let changed = false;
    const keep = new Set<string>();
    for (const list of wanted.values()) for (const d of list) keep.add(d.markingId);
    for (const [markingId, entry] of this.mounted) {
      if (keep.has(markingId)) continue;
      destroyEntry(entry);
      this.mounted.delete(markingId);
      changed = true;
    }
    for (const [containerId, group] of this.imageGroups) {
      if (wanted.has(containerId)) continue;
      group.destroy();
      this.imageGroups.delete(containerId);
      changed = true;
    }
    return changed;
  }

  /**
   * A space (container or canvas): puts the drawings of `list` in its group. On demand (decision 3
   * of the canvas-performance stage): a drawing not yet mounted is only born when its box crosses
   * `area` (the visible part of the canvas; `null` = everything), in the space or in a mirror of it; once
   * mounted, it stays, and only hides outside the area.
   */
  private renderSpace(
    containerId: string | null,
    list: readonly LayerDrawing[],
    placement: Placement,
    area: Rect | null,
    usedDragGroups: Set<string | null>,
  ): boolean {
    const { group, created } = this.groupOf(containerId);
    const views = this.mirrorDrawing.viewsOf(containerId);
    const mirrored = views.mirrors.length > 0;
    let changed = created;
    // With mirrors, moving an emptied group (a drag) repaints nothing: not a change of this layer.
    const inert = this.mirrorDrawing.active && !group.hasChildren();
    if (placeNode(group, placement) && !inert) changed = true;
    this.spaces.set(containerId, { list, placement });
    const moving = this.movingOf(list);
    const dragGroup = moving.length > 0 ? this.dragGroupOf(containerId, placement) : null;
    if (dragGroup) usedDragGroups.add(containerId);
    // A space with mirrors is only painted in its own place while something of it is on screen there.
    let here = !mirrored;
    // Set apart to know whether a node of this space changed in the drag group.
    const dragChangedBefore = this.takeDragChanged();
    const present: LayerDrawing[] = [];
    for (const drawing of list) {
      const held = this.isDragged(drawing) ? dragGroup : null;
      const { own, on } = held ? DRAGGED : presence(drawing, placement, views, this.view);
      if (!on && !this.mounted.has(drawing.markingId)) continue;
      present.push(drawing);
      if (own) here = true;
      if (this.mountOne(drawing, held ?? group, group, placement, on)) changed = true;
    }
    if (showNode(group, here)) changed = true;
    if (this.sortSpace(group, dragGroup, present, moving)) changed = true;
    // The mirrors repaint the nodes of the drag group in this layer.
    if (mirrored && this.dragChanged) changed = true;
    this.dragChanged ||= dragChangedBefore;
    return changed;
  }

  /** Orders the space's group and its drag group; `true` if it touched the space's. */
  private sortSpace(
    group: Konva.Group,
    dragGroup: Konva.Group | null,
    present: readonly LayerDrawing[],
    moving: readonly LayerDrawing[],
  ): boolean {
    const rest = present.filter((d) => !moving.includes(d));
    const changed = sortChildren(group, rest, this.mounted);
    if (
      dragGroup &&
      sortChildren(
        dragGroup,
        present.filter((d) => moving.includes(d)),
        this.mounted,
      )
    ) {
      this.dragChanged = true;
    }
    return changed;
  }

  private isDragged(drawing: LayerDrawing): boolean {
    return this.dragIds !== null && this.dragIds.has(drawing.markingId);
  }

  private movingOf(list: readonly LayerDrawing[]): LayerDrawing[] {
    return this.dragIds === null ? [] : list.filter((d) => this.isDragged(d));
  }

  /**
   * Mounts (or reuses) the drawing in `home`, adjusts the screen-pixel position and the visibility.
   * Returns `true` if it touched the usual layer (what touches the drag group goes in `dragChanged`).
   */
  private mountOne(
    drawing: LayerDrawing,
    home: Konva.Group,
    group: Konva.Group,
    placement: Placement,
    on: boolean,
  ): boolean {
    const touched = this.place(drawing, home, group);
    if ((touched & TOUCHED_DRAG) !== 0) this.dragChanged = true;
    let changed = (touched & TOUCHED_GROUP) !== 0;
    const entry = this.mounted.get(drawing.markingId);
    if (!entry) return changed;
    // Both run for every node: a placement change must not skip the visibility.
    const moved = nodesOf(entry).reduce((any, node) => {
      const placed = placeScreen(node, drawing, placement.scale, this.zoom);
      const shown = showNode(node, on);
      return placed || shown || any;
    }, false);
    if (moved && this.inDragGroup(entry.node)) this.dragChanged = true;
    else if (moved) changed = true;
    return changed;
  }

  /**
   * Pan or zoom: mounts the drawing that now crosses the screen and hides the mounted one that left it
   * (nothing is redrawn or reinstantiated). `area` is the visible part of the canvas and `zoom` the stage
   * scale. Returns `true` if any node changed.
   */
  reveal(area: Rect | null, zoom: number): boolean {
    this.view = { area, zoom };
    let changed = false;
    for (const [containerId, space] of this.spaces) {
      if (this.revealSpace(containerId, space)) changed = true;
    }
    if (this.mirrorDrawing.sync()) changed = true;
    return changed;
  }

  private revealSpace(
    containerId: string | null,
    { list, placement }: { list: readonly LayerDrawing[]; placement: Placement },
  ): boolean {
    const group = this.imageGroups.get(containerId);
    if (!group) return false;
    const views = this.mirrorDrawing.viewsOf(containerId);
    let here = views.mirrors.length === 0;
    const before = this.mounted.size;
    let changed = false;
    for (const drawing of list) {
      if (this.isDragged(drawing)) continue;
      const { own, on } = presence(drawing, placement, views, this.view);
      if (own) here = true;
      if (this.revealOne(drawing, group, placement, on)) changed = true;
    }
    if (this.mounted.size > before) {
      const present = list.filter(
        (d) => !this.isDragged(d) && this.mounted.has(d.markingId),
      );
      sortChildren(group, present, this.mounted);
    }
    if (showNode(group, here)) changed = true;
    return changed;
  }

  /** Shows or hides a mounted drawing, or mounts one that came into view; `true` if anything changed. */
  private revealOne(
    drawing: LayerDrawing,
    group: Konva.Group,
    placement: Placement,
    on: boolean,
  ): boolean {
    const entry = this.mounted.get(drawing.markingId);
    if (!entry) {
      if (on) this.mountOne(drawing, group, group, placement, true);
      return on;
    }
    let changed = false;
    for (const node of nodesOf(entry)) if (showNode(node, on)) changed = true;
    return changed;
  }

  /**
   * The stage zoom changed: redoes only the position and scale of the screen-pixel drawings (nothing is
   * redrawn). Returns `true` if any node changed.
   */
  setZoom(zoom: number): boolean {
    if (zoom === this.zoom) return false;
    this.zoom = zoom;
    let changed = false;
    for (const entry of this.mounted.values()) {
      const placement = placementOf(this.placements, entry.drawing.containerId);
      if (!placement) continue;
      for (const node of nodesOf(entry)) {
        if (!placeScreen(node, entry.drawing, placement.scale, zoom)) continue;
        if (this.inDragGroup(node)) this.dragChanged = true;
        else changed = true;
      }
    }
    return changed;
  }

  /**
   * Redoes only the drawings that use any of the `urls` (the image finished loading, failed or
   * left the cache), or all those that use any remote image when `urls` is `null` (the
   * consent or a switch changed). The new node takes the old one's place in the order.
   * Returns `true` if any was redone.
   */
  refreshImages(urls: ReadonlySet<string> | null): boolean {
    return this.redoWhere((entry) => {
      if (entry.imageUrls.length === 0) return false;
      return urls === null || entry.imageUrls.some((url) => urls.has(url));
    });
  }

  /**
   * Redoes only the drawings that use any of the package image `keys` (`packageImageKey`: the image
   * finished decoding or failed), or all those that use a package image when `keys` is `null`
   * (a library changed). Returns `true` if any was redone.
   */
  refreshPackageImages(keys: ReadonlySet<string> | null): boolean {
    return this.redoWhere((entry) => {
      if (entry.packageKeys.length === 0) return false;
      return keys === null || entry.packageKeys.some((key) => keys.has(key));
    });
  }

  /** Redraws each mounted drawing `wanted` accepts; the new node takes the old one's place in the order. */
  private redoWhere(wanted: (entry: Mounted) => boolean): boolean {
    let changed = false;
    for (const entry of this.mounted.values()) {
      if (!wanted(entry)) continue;
      const parent = this.redo(entry);
      const dragged = parent !== null && this.isDragGroup(parent);
      if (dragged) this.dragChanged = true;
      if (!dragged || this.isMirrored(entry.drawing)) changed = true;
    }
    return changed;
  }

  private isMirrored({ containerId }: LayerDrawing): boolean {
    return this.mirrorDrawing.viewsOf(containerId).mirrors.length > 0;
  }

  /** Draws the entry again, its nodes taking the old ones' places in the order; returns their parent. */
  private redo(entry: Mounted): Konva.Container | null {
    const { drawing } = entry;
    const parent = entry.node.getParent();
    const index = entry.node.zIndex();
    const overlayIndex = entry.overlay?.zIndex() ?? 0;
    destroyEntry(entry);
    const drawn = this.draw(drawing);
    if (parent) {
      parent.add(drawn.node);
      drawn.node.zIndex(index);
      if (drawn.overlay) {
        parent.add(drawn.overlay);
        drawn.overlay.zIndex(overlayIndex);
      }
      const placement = placementOf(this.placements, drawing.containerId);
      if (placement) {
        for (const node of nodesOf(drawn)) {
          placeScreen(node, drawing, placement.scale, this.zoom);
        }
      }
    }
    this.mounted.set(drawing.markingId, { drawing, ...drawn });
    return parent;
  }

  /** Destroys everything the renderer created (the received group is left to whoever created it). */
  destroy(): void {
    this.mirrorDrawing.destroy();
    for (const group of this.imageGroups.values()) group.destroy();
    for (const dragGroup of this.dragGroups.values()) dragGroup.destroy();
    this.imageGroups.clear();
    this.dragGroups.clear();
    this.mounted.clear();
  }

  private groupOf(containerId: string | null): { group: Konva.Group; created: boolean } {
    const existing = this.imageGroups.get(containerId);
    if (existing) return { group: existing, created: false };
    const group = new Konva.Group({ listening: false, name: 'component-layer-image' });
    group.setAttr('containerId', containerId ?? '');
    this.parent.add(group);
    this.imageGroups.set(containerId, group);
    return { group, created: true };
  }

  /** The container's group inside the drag group, with the position and scale of the image's group. */
  private dragGroupOf(containerId: string | null, placement: Placement): Konva.Group {
    let dragGroup = this.dragGroups.get(containerId);
    if (!dragGroup) {
      dragGroup = new Konva.Group({ listening: false, name: 'component-layer-drag' });
      this.dragTarget?.add(dragGroup);
      this.dragGroups.set(containerId, dragGroup);
      this.dragChanged = true;
    }
    if (placeNode(dragGroup, placement)) this.dragChanged = true;
    return dragGroup;
  }

  /** Destroys the drag groups of the containers that no longer have a drawing moving. */
  private dropDragGroups(used: ReadonlySet<string | null>): boolean {
    let dropped = false;
    for (const [containerId, dragGroup] of this.dragGroups) {
      if (used.has(containerId)) continue;
      dragGroup.destroy();
      this.dragGroups.delete(containerId);
      dropped = true;
    }
    return dropped;
  }

  private isDragGroup(parent: Konva.Container): boolean {
    for (const dragGroup of this.dragGroups.values())
      if (dragGroup === parent) return true;
    return false;
  }

  private inDragGroup(node: Konva.Node): boolean {
    const parent = node.getParent();
    return parent !== null && this.isDragGroup(parent);
  }

  /**
   * Puts the `drawing` in `home` (the image group or the drag one): the node that already exists and
   * is right only changes group (`moveTo`, the same node); the one with a new object is redone. Returns which
   * group it touched (`TOUCHED_*`), so the frame redraws the right layer.
   */
  private place(drawing: LayerDrawing, home: Konva.Group, group: Konva.Group): number {
    const current = this.mounted.get(drawing.markingId);
    const parent = current?.node.getParent() ?? null;
    const into = this.touchedBy(home, group);
    const reused = current ? this.reuse(current, drawing, home, group) : null;
    if (reused !== null) return reused;
    if (current) destroyEntry(current);
    const drawn = this.draw(drawing);
    for (const node of nodesOf(drawn)) home.add(node);
    this.mounted.set(drawing.markingId, { drawing, ...drawn });
    return parent === null ? into : this.touchedBy(parent, group) | into;
  }

  /**
   * The mounted node is usable if it is of the same drawing object and sits in one of this renderer's
   * groups: it only changes group. `null` if it needs to be redone.
   */
  private reuse(
    current: Mounted,
    drawing: LayerDrawing,
    home: Konva.Group,
    group: Konva.Group,
  ): number | null {
    const parent = current.node.getParent();
    if (current.drawing !== drawing || parent === null) return null;
    if (parent === home) return 0;
    if (parent !== group && !this.isDragGroup(parent)) return null;
    for (const node of nodesOf(current)) node.moveTo(home);
    return this.touchedBy(parent, group) | this.touchedBy(home, group);
  }

  private touchedBy(parent: Konva.Container, group: Konva.Group): number {
    return parent === group ? TOUCHED_GROUP : TOUCHED_DRAG;
  }

  /** The package image and person photo resolvers the host gave, for `renderScene`. */
  private imageResolvers(): Pick<RenderOptions, 'packageImage' | 'personPhoto'> {
    const { packageImage, personPhoto } = this.options;
    return {
      ...(packageImage ? { packageImage } : {}),
      ...(personPhoto ? { personPhoto } : {}),
    };
  }

  private draw(drawing: LayerDrawing): {
    node: Konva.Group;
    overlay: Konva.Group | undefined;
    imageUrls: readonly string[];
    packageKeys: readonly string[];
    images: number;
    chips: number;
    chipPhotos: number;
  } {
    const { root, overlay, imageUrls, packageImages, people } = renderScene(
      { root: drawing.root, warnings: [] },
      {
        palette: this.options.placeholder,
        showSlots: false,
        onImageLoaded: this.options.onImageLoaded,
        ...(this.options.embeddedLoad ? { embeddedLoad: this.options.embeddedLoad } : {}),
        // The main canvas does not read pixels, so an `opaque` image (no CORS) shows up; the export asks for `true`.
        pixelSafe: this.options.pixelSafe === true,
        // The overlay nodes are drawn above every drawing of the space: the layer places them.
        overlay: 'apart',
        ...(this.options.remoteImage ? { remoteImage: this.options.remoteImage } : {}),
        ...(drawing.specId === undefined ? {} : { specId: drawing.specId }),
        ...this.imageResolvers(),
      },
    );
    root.listening(false);
    overlay?.listening(false);
    const fit = (group: Konva.Group): Konva.Group =>
      drawing.clip && !drawing.screen
        ? clipped(group, drawing.clip, drawing.clipShape)
        : group;
    const node = fit(root);
    node.setAttr('markingId', drawing.markingId);
    const over = overlay && fit(overlay);
    over?.setAttr('overlayOf', drawing.markingId);
    return {
      node,
      overlay: over,
      imageUrls,
      // A cited person's photo redraws the drawing like a package image does: by key.
      packageKeys: citedKeys(packageImages, people),
      images: root.find('Image').length + (overlay?.find('Image').length ?? 0),
      ...mentionCounts(root, overlay),
    };
  }
}

/** The groups a mounted drawing owns: its base and, when it has one, its overlay. */
function nodesOf(entry: Pick<Mounted, 'node' | 'overlay'>): Konva.Group[] {
  return entry.overlay ? [entry.node, entry.overlay] : [entry.node];
}

function destroyEntry(entry: Mounted): void {
  for (const node of nodesOf(entry)) node.destroy();
}

/**
 * Wraps the scene in a group (no transform, in the container's space) clipped by the slot's
 * box: the `root` matrix does not enter the computation, the clip applies in the space where `clip` was measured.
 */
function clipped(
  root: Konva.Group,
  { x, y, width, height }: Rect,
  shapes: readonly ClipShape[] = [],
): Konva.Group {
  const wrapper = new Konva.Group({ listening: false, name: root.name() });
  wrapper.clipFunc((ctx) => {
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.closePath();
  });
  // One nested group per rounded shape: the intersection comes from the nesting.
  let holder = wrapper;
  for (const { box, radius } of shapes) {
    const inner = new Konva.Group({ listening: false });
    inner.clipFunc((ctx) => roundedBoxPath(ctx, box, radius));
    holder.add(inner);
    holder = inner;
  }
  holder.add(root);
  return wrapper;
}

/** Rounded rectangle path (per-corner radii, each capped to half the smaller side, like the frame clip). */
function roundedBoxPath(
  ctx: Pick<
    CanvasRenderingContext2D,
    'beginPath' | 'moveTo' | 'lineTo' | 'arcTo' | 'closePath'
  >,
  { x, y, width, height }: Rect,
  radius: CornerRadius,
): void {
  const list = typeof radius === 'number' ? [radius, radius, radius, radius] : radius;
  const [a, b, c, d] = list.map((r) =>
    Math.max(0, Math.min(r, width / 2, height / 2)),
  ) as [number, number, number, number];
  const [right, bottom] = [x + width, y + height];
  ctx.beginPath();
  ctx.moveTo(x + a, y);
  ctx.lineTo(right - b, y);
  ctx.arcTo(right, y, right, y + b, b);
  ctx.lineTo(right, bottom - c);
  ctx.arcTo(right, bottom, right - c, bottom, c);
  ctx.lineTo(x + d, bottom);
  ctx.arcTo(x, bottom, x, bottom - d, d);
  ctx.lineTo(x, y + a);
  ctx.arcTo(x, y, x + a, y, a);
  ctx.closePath();
}

/** The drawings that appear, per space, in drawing order (only the ones that have a position). */
function wantedBySpace(
  drawings: ReadonlyMap<string, LayerDrawing>,
  visible: (drawing: LayerDrawing) => boolean,
  placements: ReadonlyMap<string, Placement>,
): Map<string | null, LayerDrawing[]> {
  const wanted = new Map<string | null, LayerDrawing[]>();
  for (const drawing of drawings.values()) {
    if (drawing.hidden || placementOf(placements, drawing.containerId) === undefined)
      continue;
    if (!visible(drawing)) continue;
    const list = wanted.get(drawing.containerId);
    if (list) list.push(drawing);
    else wanted.set(drawing.containerId, [drawing]);
  }
  return wanted;
}

/** The space's position: the container's or, on the canvas (`null`), the identity. */
function placementOf(
  placements: ReadonlyMap<string, Placement>,
  containerId: string | null,
): Placement | undefined {
  return containerId === null ? IDENTITY_PLACEMENT : placements.get(containerId);
}

/**
 * Where a screen-pixel drawing goes: shrunk by the image scale and the zoom (fixed size on screen), with
 * the drawing's anchor point on the same point of the marking's rectangle. `null` without `screen`.
 */
function screenBox(
  { screen, root }: LayerDrawing,
  imageScale: number,
  zoom: number,
): ScreenBox | null {
  if (!screen) return null;
  const k = 1 / (zoom * imageScale);
  const [fx, fy] = ANCHOR_FRACTION[screen.anchor];
  const x = screen.rect.x + fx * (screen.rect.width - root.width * k);
  const y = screen.rect.y + fy * (screen.rect.height - root.height * k);
  return { x, y, k };
}

/** Puts a screen-pixel drawing's node in its `screenBox`; `true` if anything changed. */
function placeScreen(
  node: Konva.Group,
  drawing: LayerDrawing,
  imageScale: number,
  zoom: number,
): boolean {
  const box = screenBox(drawing, imageScale, zoom);
  if (!box) return false;
  const { x, y, k } = box;
  if (node.x() === x && node.y() === y && node.scaleX() === k && node.scaleY() === k) {
    return false;
  }
  node.setAttrs({ x, y, scaleX: k, scaleY: k });
  return true;
}

/** Margin (screen px) around the drawing's box: shadow, stroke and whatever exceeds the box. */
const ON_SCREEN_MARGIN = 64;

/**
 * Does the drawing's box cross the visible part of the canvas? Only to decide whether the drawing is born and
 * shows; `area` `null` = everything in view. The box comes from the scene itself (matrix and `root` size) or,
 * for the screen-pixel drawing, from the anchor in the marking's rectangle.
 */
function onScreen(
  drawing: LayerDrawing,
  placement: Placement,
  zoom: number,
  area: Rect | null,
): boolean {
  if (area === null) return true;
  const fixed = screenBox(drawing, placement.scale, zoom);
  let box: Rect;
  if (fixed) {
    const { x, y, k } = fixed;
    box = { x, y, width: drawing.root.width * k, height: drawing.root.height * k };
  } else {
    const visible = cachedVisibleBox(drawing);
    // Child entirely outside the slot's box: there is nothing to show.
    if (visible === null) return false;
    box = visible;
  }
  const margin = ON_SCREEN_MARGIN / zoom;
  const x = placement.x + box.x * placement.scale;
  const y = placement.y + box.y * placement.scale;
  return (
    x + box.width * placement.scale + margin > area.x &&
    x - margin < area.x + area.width &&
    y + box.height * placement.scale + margin > area.y &&
    y - margin < area.y + area.height
  );
}

/** Where a drawing is on screen: in its own space (`own`) and anywhere, mirrors included (`on`). */
function presence(
  drawing: LayerDrawing,
  placement: Placement,
  { own: placed, mirrors }: SpaceViews,
  { area, zoom }: { area: Rect | null; zoom: number },
): { own: boolean; on: boolean } {
  const own = placed && onScreen(drawing, placement, zoom, area);
  const on = own || mirrors.some((at) => onScreen(drawing, at, zoom, area));
  return { own, on };
}

/** Visible box of the drawing: the scene's, reduced by the child's slot `clip` (if it has one). */
const visibleBoxes = new WeakMap<LayerDrawing, Rect | null>();

function cachedVisibleBox(drawing: LayerDrawing): Rect | null {
  const scene = cachedSceneBox(drawing.root);
  if (!drawing.clip) return scene;
  let box = visibleBoxes.get(drawing);
  if (box === undefined) {
    box = intersectRects(scene, drawing.clip);
    visibleBoxes.set(drawing, box);
  }
  return box;
}

/** Intersection of two rectangles; `null` if they do not touch (touching still counts). */
function intersectRects(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right < x || bottom < y) return null;
  return { x, y, width: right - x, height: bottom - y };
}

/** The box only depends on the scene (project data): pan and zoom do not recompute it. */
const sceneBoxes = new WeakMap<FrameNode, Rect>();

function cachedSceneBox(root: FrameNode): Rect {
  let box = sceneBoxes.get(root);
  if (!box) {
    box = sceneBox(root);
    sceneBoxes.set(root, box);
  }
  return box;
}

/** Box (marking space) of a scene with matrix `[a, b, c, d, e, f]` and size `width × height`. */
function sceneBox({ transform, width, height }: FrameNode): Rect {
  const [a, b, c, d, e, f] = transform;
  const xs = [e, a * width + e, c * height + e, a * width + c * height + e];
  const ys = [f, b * width + f, d * height + f, b * width + d * height + f];
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Leaves the group's children in the order of `list` (the bases, then the overlays); `true` if it had to touch anything. */
function sortChildren(
  group: Konva.Group,
  list: readonly LayerDrawing[],
  mounted: ReadonlyMap<string, Mounted>,
): boolean {
  // The bases in drawing order, then the overlays (second pass) in the same order.
  const entries = list.flatMap((drawing) => mounted.get(drawing.markingId) ?? []);
  const wanted = [
    ...entries.map((entry) => entry.node),
    ...entries.flatMap((entry) => entry.overlay ?? []),
  ];
  const children = group.getChildren();
  if (wanted.every((node, index) => children[index] === node)) return false;
  wanted.forEach((node, index) => node.zIndex(index));
  return true;
}

/** How many nodes with this name a drawing and its overlay hold. */
function countNamed(
  root: Konva.Group,
  overlay: Konva.Group | undefined,
  name: string,
): number {
  return root.find(`.${name}`).length + (overlay?.find(`.${name}`).length ?? 0);
}

/** The keys a drawing is redone by: its package images and, as `personPhotoKey`, the people whose photo it shows. */
function citedKeys(
  packageImages: readonly string[],
  people: readonly string[],
): readonly string[] {
  return people.length === 0
    ? packageImages
    : [...packageImages, ...people.map(personPhotoKey)];
}

/** The mention chips of a drawing and how many of them show a photo. */
function mentionCounts(
  root: Konva.Group,
  overlay: Konva.Group | undefined,
): { chips: number; chipPhotos: number } {
  return {
    chips: countNamed(root, overlay, 'mention-avatar'),
    chipPhotos: countNamed(root, overlay, 'mention-photo'),
  };
}
