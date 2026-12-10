// What a touch or drag would do at a canvas point: pan, move/resize
// the selected item, draw, pick an item or select by touch.
// Pure functions (no DOM or Konva), tested in `tests/canvas/input/`.
import {
  canEditArrow,
  canEditImagePlacement,
  canEditMarkingGeometry,
  canMoveItems,
  containsRect,
  imageCanvasRect,
  markingCanvasRectOf,
  projectIndex,
  type Marking,
  type MarkingVisibility,
  type Project,
  type ProjectContainer,
  type Rect,
  type ResizeAxes,
  type ThreadAnchor,
} from '../../model';
import {
  resolveSelection,
  type EditorMode,
  type Selection,
  type SelectionItem,
} from '../../store/ui';
import {
  arrowHandleAt,
  arrowsAt,
  isOnLinkHandle,
  type ArrowHandle,
  type ArrowShape,
} from '../arrowGeometry';
import type { DragMode } from '../gestureMachine';
import type { ReviewShape } from '../reviewMarks';
import {
  cornerAt,
  containerTitleAt,
  imageAt,
  pointInRect,
  type Corner,
  type Handle,
} from '../imageGeometry';
import {
  canvasToImagePixel,
  floatingAt,
  handleAt,
  handlePoint,
  handleHitRadius,
  handlesFor,
  markingCanvasRect,
  markingChainAt,
  nextInChain,
} from '../markingGeometry';
import type { Point } from '../viewport';
import {
  TOUCH_ARROW_TOLERANCE,
  TOUCH_HANDLE_MIN_RADIUS,
  TOUCH_HANDLE_RADIUS,
} from './touch';

export { ABSORB_TOLERANCE } from '../containment';

/** Distance (screen px) within which a new touch counts as "at the same point". */
export const TAP_REPEAT_DISTANCE = 12;
/** Half of the handle's touch area (screen px): 22 → 44 px, above the 24 minimum. */
export const HANDLE_HIT_RADIUS = 22;

export type Intent =
  | { readonly kind: 'pan' }
  | { readonly kind: 'move-image'; readonly containerId: string }
  | {
      readonly kind: 'resize-image';
      readonly containerId: string;
      readonly corner: Corner;
    }
  | { readonly kind: 'move-marking'; readonly markingId: string }
  | {
      readonly kind: 'resize-marking';
      readonly markingId: string;
      /** A corner, or (a materialized marking, decision 19 of #3136) the middle of an edge. */
      readonly handle: Handle;
    }
  /** Draw: null `containerId` = in the empty canvas (canvas marking). */
  | { readonly kind: 'draw'; readonly containerId: string | null }
  /**
   * Multiple selection (ME2): dragging any selected item takes the whole selection, each
   * item in its own space (`moveItems`). Takes the items that existed when the pointer was pressed.
   */
  | { readonly kind: 'move-items'; readonly items: readonly SelectionItem[] }
  /**
   * Link handle of the selected marking (ME4): pulling from it to another marking creates an arrow
   * that leaves the selected one.
   */
  | { readonly kind: 'arrow-link'; readonly markingId: string }
  /**
   * Handle of the selected arrow (ME4): the tip (switch marking or side), a waypoint
   * (move) or the middle of a segment (dragging creates a waypoint).
   */
  | {
      readonly kind: 'arrow-handle';
      readonly arrowId: string;
      readonly handle: ArrowHandle;
    }
  /** On the selected, locked item: dragging does nothing ("not allowed" cursor). */
  | { readonly kind: 'locked' }
  /**
   * Rectangle selection (SM2): Shift+drag where, without Shift, there would be pan or drawing. Adds to the
   * selection the items entirely inside the rectangle; does not change the project.
   */
  | { readonly kind: 'select-rect' };

const PAN: Intent = { kind: 'pan' };
const LOCKED: Intent = { kind: 'locked' };
const RECT_SELECT: Intent = { kind: 'select-rect' };
const EMPTY_RECT: Rect = { x: 0, y: 0, width: 0, height: 0 };

/** Editor state that decides the intent (read without subscribing, at the moment of the event). */
export interface IntentContext {
  readonly project: Project | null;
  readonly readOnly: boolean;
  readonly mode: EditorMode;
  /** Primary item of the selection (the last clicked): it is the one with handles. */
  readonly selection: Selection;
  /**
   * All the selected items that exist in the project, the primary last. With two or more,
   * dragging inside any of them moves the whole selection; with just one, `selection` applies.
   */
  readonly items: readonly SelectionItem[];
  /**
   * Visibility of the markings in the display mode: a hidden marking does not count as "inside"
   * (it does not appear on screen), but is still moved with the selection. Without the map, all count.
   */
  readonly visibility?: ReadonlyMap<string, MarkingVisibility>;
  /**
   * Arrows drawn (both ends in view, the filter's Arrows item on): what the
   * touch reaches and where the selected arrow's handles are. Without the field, there is no arrow on touch.
   */
  readonly arrows?: readonly ArrowShape[];
  /**
   * Rectangles of the names above the containers (canvas): dragging by the selected container's name
   * moves it. Without the field, the name does not count.
   */
  readonly titles?: ReadonlyMap<string, Rect>;
  /**
   * The axes of each materialized marking that read a number field (decision 19 of #3136): its handles are those
   * edges. A marking without an entry is an observation marking: four corners. Without the field, every marking is.
   */
  readonly resizeAxes?: ReadonlyMap<string, ResizeAxes>;
  /** Screen pixels per canvas unit. */
  readonly zoom: number;
  /** Space pressed: dragging always pans. */
  readonly spaceDown: boolean;
  /**
   * Shift pressed with the mouse (left button) outside the review: the drag that would pan or
   * draw becomes `select-rect`, even in read-only. Only the pointer touch turns it on.
   */
  readonly rectSelect?: boolean;
  /**
   * A perspective is open (stage #659, decision 5): what only applies in the Main one does not start.
   * It does not draw in the empty canvas (canvas marking); drawing inside a container and every arrow handle
   * (tips, waypoints, segments; stage #2798, decision 15) continue.
   */
  readonly perspectiveOpen?: boolean;
  /**
   * The press is a finger's (decisions 8, 10 and 11 of #4733): the selected item moves from any
   * point inside it (no `grabTopmost`), a locked one pans, and the handles have the finger's reach.
   */
  readonly touch?: boolean;
}

/**
 * What a drag starting at `c` (canvas) would do. In Navigate, the handles of the
 * selected item resize and dragging the item moves it; with several items selected, the handles
 * remain only the primary's and dragging inside any selected item moves all
 * (`move-items`, or `locked` if any cannot go). In Draw,
 * dragging always creates a marking (without handles, so as not to disturb drawing children near
 * the parent's corners): over an image, attached to it; in the void, a canvas marking. Pan
 * in Draw mode stays with the space bar, the middle button and the wheel.
 */
export function intentAt(ctx: IntentContext, c: Point): Intent {
  const intent = ctx.touch
    ? touchIntent(baseIntentAt(ctx, c))
    : grabTopmost(ctx, c, baseIntentAt(ctx, c));
  const swap = ctx.rectSelect && ctx.project && !ctx.spaceDown;
  return swap && (intent.kind === 'pan' || intent.kind === 'draw') ? RECT_SELECT : intent;
}

/** With a finger, the selected item's own intent applies; a locked one pans (decision 11). */
function touchIntent(intent: Intent): Intent {
  return intent.kind === 'locked' ? PAN : intent;
}

/** Marking handle radius (canvas units) for a marking whose smaller side is `minSide` screen px. */
function markingHandleRadius(ctx: IntentContext, minSide: number): number {
  const radius = ctx.touch
    ? handleHitRadius(minSide, TOUCH_HANDLE_RADIUS, TOUCH_HANDLE_MIN_RADIUS)
    : handleHitRadius(minSide);
  return radius / ctx.zoom;
}

/**
 * A press grabs the item that a click at the point would select (the first of `hitChain`), not the
 * item that happens to be selected below or above it: a move that starts over another item moves
 * that one (the pointer then selects it), and a handle of the selection reached through another
 * item's area is not a resize (with Shift it starts the rectangle). Handles of the selection that
 * sit where no item is (or where a selected item is) stay as they are; several selected items
 * move together, as before.
 */
function grabTopmost(ctx: IntentContext, c: Point, intent: Intent): Intent {
  const { project } = ctx;
  if (!project || ctx.items.length > 1) return intent;
  if (!isResize(intent) && !isMove(intent)) return intent;
  const hits = hitChain(project, ctx.visibility ?? new Map(), c, undefined, ctx.titles);
  const top = hits.find((item) => item.kind !== 'arrow');
  if (!top || isSelectedItem(ctx, top)) return intent;
  return isResize(intent) ? resizeUnder(ctx, project, intent, top) : moveOf(project, top);
}

/**
 * A handle of the selection reached through `top`, another item: with Shift it starts the
 * rectangle, unless `top` wraps the selection (its container or ancestor), whose area is the
 * selection's own surroundings.
 */
function resizeUnder(
  ctx: IntentContext,
  project: Project,
  intent: ResizeIntent,
  top: HitItem,
): Intent {
  const wraps = containsRect(canvasRectOf(project, top), selectedRect(project, intent));
  return ctx.rectSelect && !ctx.spaceDown && !wraps ? RECT_SELECT : intent;
}

type ResizeIntent = Extract<Intent, { kind: 'resize-marking' | 'resize-image' }>;

function isResize(intent: Intent): intent is ResizeIntent {
  return intent.kind === 'resize-marking' || intent.kind === 'resize-image';
}

function isMove(intent: Intent): boolean {
  return intent.kind === 'move-marking' || intent.kind === 'move-image';
}

function isSelectedItem(ctx: IntentContext, item: HitItem): boolean {
  const same = (i: HitItem) => i.kind === item.kind && i.id === item.id;
  return ctx.items.some(same) || (ctx.selection !== null && same(ctx.selection));
}

/** Dragging `item` (the topmost under a press): move it, or `locked` if it cannot go. */
function moveOf(project: Project, item: HitItem): Intent {
  if (item.kind === 'marking') {
    return canEditMarkingGeometry(project, item.id)
      ? { kind: 'move-marking', markingId: item.id }
      : LOCKED;
  }
  return canEditImagePlacement(project, item.id)
    ? { kind: 'move-image', containerId: item.id }
    : LOCKED;
}

function canvasRectOf(project: Project, item: HitItem): Rect {
  const index = projectIndex(project);
  const marking = item.kind === 'marking' ? index.markings.get(item.id) : undefined;
  const container = item.kind === 'image' ? index.containers.get(item.id) : undefined;
  if (marking) return markingCanvasRectOf(project, marking);
  return container ? imageCanvasRect(container, container.placement) : EMPTY_RECT;
}

/** Canvas rectangle of the item that a resize intent targets. */
function selectedRect(project: Project, intent: ResizeIntent): Rect {
  return canvasRectOf(
    project,
    intent.kind === 'resize-marking'
      ? { kind: 'marking', id: intent.markingId }
      : { kind: 'image', id: intent.containerId },
  );
}

/** The handle of the marking under the point: the ones its axes give (`handlesFor`), the closest within the radius. */
function markingHandleAt(
  ctx: IntentContext,
  markingId: string,
  rect: Rect,
  c: Point,
  radius: number,
): Handle | null {
  const handles = handlesFor(ctx.resizeAxes?.get(markingId));
  return ctx.touch
    ? fingerHandleAt(rect, c, radius, handles)
    : handleAt(rect, c, radius, handles);
}

/**
 * With a finger, inside the rectangle a handle reaches at most half of the way to its center, so a small
 * marking keeps a move area there: at Fit all a 21.6 x 7.3 px marking has every corner within the
 * finger's 16 px of its center (R113.3). A press right on a handle still resizes.
 */
function fingerHandleAt(
  rect: Rect,
  c: Point,
  radius: number,
  handles: readonly Handle[],
): Handle | null {
  const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  const inside = pointInRect(c, rect);
  let best: Handle | null = null;
  let bestDistance = Infinity;
  for (const handle of handles) {
    const p = handlePoint(rect, handle);
    const toCenter = Math.max(Math.abs(p.x - center.x), Math.abs(p.y - center.y));
    const d = Math.max(Math.abs(p.x - c.x), Math.abs(p.y - c.y));
    // Outside the rectangle there is no move to keep: the full reach applies.
    const reach = inside ? Math.min(radius, toCenter / 2) : radius;
    if (d <= reach && d < bestDistance) {
      best = handle;
      bestDistance = d;
    }
  }
  return best;
}

function baseIntentAt(ctx: IntentContext, c: Point): Intent {
  const { project, zoom } = ctx;
  if (ctx.spaceDown || !project || ctx.readOnly) return PAN;
  if (ctx.mode === 'draw') {
    const image = imageAt(project.containers, c);
    // In a perspective, the canvas marking (outside a container) belongs only to the Main one.
    if (!image && ctx.perspectiveOpen) return PAN;
    return { kind: 'draw', containerId: image?.id ?? null };
  }
  if (ctx.items.length >= 2) return multiIntentAt(ctx, project, c);
  const selected = resolveSelection(project, ctx.selection);
  if (selected?.kind === 'arrow')
    return arrowIntentAt(ctx, project, selected.arrow.id, c) ?? PAN;
  if (selected?.kind === 'marking') {
    const rect = markingCanvasRect(selected.space.placement, selected.marking.rect);
    // The link handle sits outside the rectangle and also applies when locked: creating the arrow does not change the
    // marking.
    if (isOnLinkHandle(rect, c, zoom, ctx.touch ? TOUCH_HANDLE_RADIUS : undefined)) {
      return { kind: 'arrow-link', markingId: selected.marking.id };
    }
    const radius = markingHandleRadius(ctx, Math.min(rect.width, rect.height) * zoom);
    const markingId = selected.marking.id;
    // Locked (it or an ancestor): no handles and no moving. Locked descendants do not
    // count: moving the parent takes them along.
    const editable = canEditMarkingGeometry(project, markingId);
    const handle = editable ? markingHandleAt(ctx, markingId, rect, c, radius) : null;
    if (handle) return { kind: 'resize-marking', markingId, handle };
    if (pointInRect(c, rect)) {
      return editable ? { kind: 'move-marking', markingId } : LOCKED;
    }
  }
  if (selected?.kind === 'image') {
    const { image } = selected;
    const rect = imageCanvasRect(image, image.placement);
    const onTitle = onContainerTitle(ctx, image.id, c);
    if (!canEditImagePlacement(project, image.id)) {
      return pointInRect(c, rect) || onTitle ? LOCKED : PAN;
    }
    const corner = cornerAt(rect, c, HANDLE_HIT_RADIUS / zoom);
    if (corner) return { kind: 'resize-image', containerId: image.id, corner };
    if (pointInRect(c, rect) || onTitle) {
      return { kind: 'move-image', containerId: image.id };
    }
  }
  return PAN;
}

/** Is the point on the label of the name of container `id` (`ctx.titles`)? */
function onContainerTitle(ctx: IntentContext, id: string, c: Point): boolean {
  const title = ctx.titles?.get(id);
  return title !== undefined && pointInRect(c, title);
}

/**
 * Multiple selection: the primary's handles resize the primary; outside them, a point inside the
 * rectangle (in the canvas) of any selected item starts the joint drag, if all can go
 * (all or nothing), or it is `locked`; outside all of them, pan.
 */
function multiIntentAt(ctx: IntentContext, project: Project, c: Point): Intent {
  const { items, zoom } = ctx;
  const selected = resolveSelection(project, ctx.selection);
  if (selected?.kind === 'arrow') {
    // The primary arrow's handles apply with several items; outside them, the rest of the joint drag.
    const arrowIntent = arrowIntentAt(ctx, project, selected.arrow.id, c);
    if (arrowIntent) return arrowIntent;
  }
  if (selected?.kind === 'marking') {
    const rect = markingCanvasRect(selected.space.placement, selected.marking.rect);
    const radius = markingHandleRadius(ctx, Math.min(rect.width, rect.height) * zoom);
    const markingId = selected.marking.id;
    const handle = canEditMarkingGeometry(project, markingId)
      ? markingHandleAt(ctx, markingId, rect, c, radius)
      : null;
    if (handle) return { kind: 'resize-marking', markingId, handle };
  } else if (selected?.kind === 'image') {
    const { image } = selected;
    const corner = canEditImagePlacement(project, image.id)
      ? cornerAt(imageCanvasRect(image, image.placement), c, HANDLE_HIT_RADIUS / zoom)
      : null;
    if (corner) return { kind: 'resize-image', containerId: image.id, corner };
  }
  const index = projectIndex(project);
  const inside = items.some((item) => {
    if (item.kind === 'image') {
      const container = index.containers.get(item.id);
      return (
        container !== undefined &&
        (pointInRect(c, imageCanvasRect(container, container.placement)) ||
          onContainerTitle(ctx, item.id, c))
      );
    }
    const marking = index.markings.get(item.id);
    if (!marking || ctx.visibility?.get(item.id) === 'hidden') return false;
    return pointInRect(c, markingCanvasRectOf(project, marking));
  });
  if (!inside) return PAN;
  return canMoveItems(project, items) ? { kind: 'move-items', items } : LOCKED;
}

/**
 * The intent of a point on the selected arrow (the primary): one of its handles, or `locked` over the
 * stroke of a locked arrow (no handles); `null` outside the handles. An arrow that is not
 * drawn (hidden end, Arrows item off) has no handles.
 */
function arrowIntentAt(
  ctx: IntentContext,
  project: Project,
  arrowId: string,
  c: Point,
): Intent | null {
  const shape = ctx.arrows?.find((s) => s.arrow.id === arrowId);
  if (!shape) return null;
  if (!canEditArrow(project, arrowId)) {
    return arrowsAt([shape], c, ctx.zoom).length > 0 ? LOCKED : null;
  }
  const handle = ctx.touch
    ? arrowHandleAt(shape, c, ctx.zoom, TOUCH_HANDLE_RADIUS, TOUCH_ARROW_TOLERANCE)
    : arrowHandleAt(shape, c, ctx.zoom);
  // Every handle works in a perspective too (stage #2798, decision 15): the route goes to its own layout.
  return handle ? { kind: 'arrow-handle', arrowId, handle } : null;
}

/** Markings that accept touch: those hidden by the display mode are left out. */
export function selectableMarkings(
  project: Project,
  visibility: ReadonlyMap<string, MarkingVisibility>,
): readonly Marking[] {
  return project.markings.filter((m) => visibility.get(m.id) !== 'hidden');
}

/** Was the touch at `c` near the previous one (`last`), within `distance` screen px? */
export function isRepeatTap(
  last: Point | null,
  c: Point,
  zoom: number,
  distance: number = TAP_REPEAT_DISTANCE,
): boolean {
  return last !== null && Math.hypot(c.x - last.x, c.y - last.y) * zoom <= distance;
}

/** Item that a touch can select. */
export type HitItem = NonNullable<Selection>;

/** The arrows the touch reaches: the drawn ones and the zoom (the reach is in screen px). */
export interface ArrowHit {
  readonly shapes: readonly ArrowShape[];
  readonly zoom: number;
  /** Screen px from the stroke that still catch the arrow; the mouse's default when absent. */
  readonly tolerance?: number;
}

/**
 * Everything a touch at `c` (canvas) reaches, from the first to receive the touch to the last (the chain
 * of "click again goes up"):
 *
 * 1. the floating markings under the point, wherever they are (the top one first);
 * 1b. the arrows within `ARROW_HIT_TOLERANCE` screen px of the point (`arrows`; the nearest first);
 * 1c. the name label above a container (`titles`): the container and the canvas markings that
 *    contain it, even if it is entirely covered with markings;
 * 2. inside a container: the innermost marking → the ancestors → the container → the canvas markings
 *    that contain it (through the container's `parentId` chain) → the other canvas
 *    markings overlapping the point;
 * 3. outside the containers: the canvas markings under the point, the innermost first and then the
 *    ancestors.
 *
 * Markings hidden by visibility are left out.
 */
export function hitChain(
  project: Project,
  visibility: ReadonlyMap<string, MarkingVisibility>,
  c: Point,
  arrows?: ArrowHit,
  titles?: ReadonlyMap<string, Rect>,
): HitItem[] {
  const markings = selectableMarkings(project, visibility);
  const selectable = new Set(markings.map((m) => m.id));
  const chain: HitItem[] = [];
  const seen = new Set<string>();
  const add = (pick: HitItem) => {
    const key = `${pick.kind}:${pick.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    chain.push(pick);
  };
  for (const m of floatingAt(markings, c)) add({ kind: 'marking', id: m.id });
  // The arrows stay above the markings and the containers, and below the floating ones.
  if (arrows) {
    for (const shape of arrowsAt(arrows.shapes, c, arrows.zoom, arrows.tolerance)) {
      add({ kind: 'arrow', id: shape.arrow.id });
    }
  }
  // The canvas markings that contain the container, from the inside out.
  const addCanvasParents = (container: ProjectContainer) => {
    const byId = projectIndex(project).markings;
    let parentId = container.parentId;
    for (let guard = byId.size; parentId !== null && guard > 0; guard--) {
      const parent = byId.get(parentId);
      if (!parent) break;
      if (selectable.has(parent.id)) add({ kind: 'marking', id: parent.id });
      parentId = parent.parentId;
    }
  };
  const titled = titles ? containerTitleAt(project.containers, titles, c) : null;
  if (titled) {
    add({ kind: 'image', id: titled.id });
    addCanvasParents(titled);
  }
  const image = imageAt(project.containers, c);
  if (image) {
    const pixel = canvasToImagePixel(image.placement, c);
    for (const m of markingChainAt(markings, image.id, pixel)) {
      add({ kind: 'marking', id: m.id });
    }
    add({ kind: 'image', id: image.id });
    addCanvasParents(image);
  }
  for (const m of markingChainAt(markings, null, c)) add({ kind: 'marking', id: m.id });
  return chain;
}

/**
 * A live removed marking or container that the review's Both view draws faded (stage #3206, RV4,
 * decision 7): the review shape, which carries the space's `placement` and the `rect` in that space.
 * It is not in the previewed project, so it is not in `hitChain` on its own.
 */
export type RemovedHit = Pick<
  ReviewShape,
  'entity' | 'id' | 'placement' | 'rect' | 'containerId'
>;

/** The marking-like geometry of a chain item: its space (`null`: the canvas) and its rectangle. */
interface ChainGeometry {
  readonly containerId: string | null;
  readonly rect: Rect;
}

const removedCanvasRect = (hit: RemovedHit): Rect =>
  markingCanvasRect(hit.placement, hit.rect);

/**
 * The review's click chain in Both (decision 7): the preview's `hitChain` plus what leaves.
 *
 * - Each removed marking under the point, from the innermost (smallest area) out, goes before the
 *   first chain item that is not a marking of its own space lying entirely inside its rectangle;
 *   the floating markings and the arrows at the start of the chain stay first.
 * - A removed container under the point goes at the end (its markings are not drawn).
 *
 * Without `removed` (outside the review, in Before and in After) it is the plain `hitChain`.
 */
export function reviewChain(
  project: Project,
  visibility: ReadonlyMap<string, MarkingVisibility>,
  c: Point,
  arrows?: ArrowHit,
  titles?: ReadonlyMap<string, Rect>,
  removed?: readonly RemovedHit[],
): HitItem[] {
  const chain = hitChain(project, visibility, c, arrows, titles);
  if (!removed || removed.length === 0) return chain;
  const under = removed.filter((r) => pointInRect(c, removedCanvasRect(r)));
  insertRemovedMarkings(chain, project, under);
  const images = new Set(chain.filter((i) => i.kind === 'image').map((i) => i.id));
  for (const r of under) {
    if (r.entity === 'image' && !images.has(r.id)) {
      chain.push({ kind: 'image', id: r.id });
      images.add(r.id);
    }
  }
  return chain;
}

function insertRemovedMarkings(
  chain: HitItem[],
  project: Project,
  under: readonly RemovedHit[],
): void {
  const markings = projectIndex(project).markings;
  const geometry = new Map<string, ChainGeometry>();
  const geometryOf = (item: HitItem | undefined): ChainGeometry | null => {
    if (item?.kind !== 'marking') return null;
    const placed = geometry.get(item.id);
    if (placed) return placed;
    const marking = markings.get(item.id);
    return marking ? { containerId: marking.containerId, rect: marking.rect } : null;
  };
  // Floating markings and arrows stay first.
  let first = 0;
  while (first < chain.length && staysFirst(chain[first], markings)) first++;
  const area = (r: RemovedHit) =>
    removedCanvasRect(r).width * removedCanvasRect(r).height;
  const ordered = under
    .filter((r) => r.entity === 'marking')
    .sort((a, b) => area(a) - area(b));
  const inChain = new Set(chain.filter((i) => i.kind === 'marking').map((i) => i.id));
  // The canvas space comes last in `hitChain`, after the containers and their markings.
  let canvasFirst = first;
  chain.forEach((item, index) => {
    if (item.kind === 'image' || geometryOf(item)?.containerId) canvasFirst = index + 1;
  });
  for (const r of ordered) {
    if (inChain.has(r.id)) continue;
    inChain.add(r.id);
    const space = r.containerId ?? null;
    const at = insertionPoint(chain, r, space === null ? canvasFirst : first, geometryOf);
    chain.splice(at, 0, { kind: 'marking', id: r.id });
    // An insertion before the canvas space pushes it one place to the end.
    if (space !== null && at <= canvasFirst) canvasFirst++;
    geometry.set(r.id, { containerId: space, rect: r.rect });
  }
}

/** Where a removed marking goes: from `start`, past the markings of its space that lie inside its rectangle. */
function insertionPoint(
  chain: readonly HitItem[],
  r: RemovedHit,
  start: number,
  geometryOf: (item: HitItem | undefined) => ChainGeometry | null,
): number {
  const space = r.containerId ?? null;
  let at = start;
  while (at < chain.length) {
    const g = geometryOf(chain[at]);
    if (!g || g.containerId !== space || !containsRect(r.rect, g.rect)) break;
    at++;
  }
  return at;
}

function staysFirst(
  item: HitItem | undefined,
  markings: ReadonlyMap<string, Marking>,
): boolean {
  if (!item) return false;
  if (item.kind === 'arrow') return true;
  return item.kind === 'marking' && markings.get(item.id)?.floating === true;
}

/**
 * Selection after a touch at `c`: the first of the chain (`hitChain`); touching again at the same
 * point (`repeat`) goes up one step and, after the last, returns to the first. Outside everything, nothing.
 * In the review's Both view, `removed` adds what leaves to the chain (`reviewChain`).
 */
export function tapSelection(
  project: Project | null,
  selection: Selection,
  visibility: ReadonlyMap<string, MarkingVisibility>,
  c: Point,
  repeat: boolean,
  arrows?: ArrowHit,
  titles?: ReadonlyMap<string, Rect>,
  removed?: readonly RemovedHit[],
): Selection {
  if (!project) return null;
  const chain = reviewChain(project, visibility, c, arrows, titles, removed);
  const keyOf = (pick: HitItem) => `${pick.kind}:${pick.id}`;
  const next = nextInChain(chain.map(keyOf), selection ? keyOf(selection) : null, repeat);
  return chain.find((pick) => keyOf(pick) === next) ?? null;
}

/**
 * The `point` anchor of the click at `c` (canvas): in the highest container under it, or in the
 * canvas, where it carries the open page (`pageId`; stage #883, PG4) when there is one.
 */
export function pointAnchorAt(
  project: Project,
  c: Point,
  pageId?: string,
): Extract<ThreadAnchor, { kind: 'point' }> {
  const image = imageAt(project.containers, c);
  if (!image) {
    return pageId === undefined
      ? { kind: 'point', containerId: null, x: c.x, y: c.y }
      : { kind: 'point', containerId: null, x: c.x, y: c.y, pageId };
  }
  const pixel = canvasToImagePixel(image.placement, c);
  return { kind: 'point', containerId: image.id, x: pixel.x, y: pixel.y };
}

/**
 * Where the Comment button's click opens the thread (decision 25): on the marking or arrow under `c`
 * (the innermost) or, in an empty place of the canvas or of a container, at a point (`pointAnchorAt`).
 */
export function commentAnchorAt(
  project: Project,
  visibility: ReadonlyMap<string, MarkingVisibility>,
  c: Point,
  arrows?: ArrowHit,
  titles?: ReadonlyMap<string, Rect>,
  pageId?: string,
): ThreadAnchor {
  const hit = hitChain(project, visibility, c, arrows, titles).find(
    (item) => item.kind !== 'image',
  );
  if (hit) return { kind: hit.kind, id: hit.id };
  return pointAnchorAt(project, c, pageId);
}

export function dragModeOf(intent: Intent): DragMode {
  if (intent.kind === 'pan' || intent.kind === 'draw') return intent.kind;
  if (intent.kind === 'select-rect') return 'select';
  return intent.kind === 'move-image' ||
    intent.kind === 'move-marking' ||
    intent.kind === 'move-items' ||
    intent.kind === 'locked'
    ? 'move'
    : 'resize';
}

/** The resize cursor of a handle: the diagonal of a corner, the axis of an edge. */
function handleCursor(handle: Handle): string {
  if (handle === 'e' || handle === 'w') return 'ew-resize';
  if (handle === 'n' || handle === 's') return 'ns-resize';
  return handle === 'nw' || handle === 'se' ? 'nwse-resize' : 'nesw-resize';
}

/** Mouse cursor resting over a point with the given intent. */
export function cursorFor(intent: Intent): string {
  switch (intent.kind) {
    case 'move-image':
    case 'move-marking':
    case 'move-items':
      return 'move';
    case 'resize-image':
      return intent.corner === 'nw' || intent.corner === 'se'
        ? 'nwse-resize'
        : 'nesw-resize';
    case 'resize-marking':
      return handleCursor(intent.handle);
    case 'draw':
    case 'select-rect':
      return 'crosshair';
    case 'locked':
      return 'not-allowed';
    case 'arrow-link':
      return 'crosshair';
    case 'arrow-handle':
      if (intent.handle.kind === 'segment') {
        return intent.handle.axis === 'x' ? 'ew-resize' : 'ns-resize';
      }
      return intent.handle.kind === 'end' ? 'crosshair' : 'move';
    case 'pan':
      return '';
  }
}
