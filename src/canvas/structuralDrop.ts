// The drop target of a dragged materialized marking (stage #3087, MS4, decision 12): the slot box under the pointer
// with the index where it would be inserted, or the observation marking that holds it, or nothing (loose).
// Pure functions, without DOM or Konva, tested in `tests/canvas/structuralDrop.test.ts`.
import {
  IDENTITY_PLACEMENT,
  containsRect,
  descendantIds,
  effectiveDensity,
  materializedIds,
  markingCanvasRectOf,
  projectIndex,
  rectsOverlap,
  slotFlows,
  type ComponentCatalog,
  type ComponentDrawing,
  type Marking,
  type MarkingVisibility,
  type Placement,
  type Project,
  type Rect,
  type SlotFlow,
} from '../model';
import { pointInRect } from './imageGeometry';
import { markingCanvasRect } from './markingGeometry';
import type { Point } from './viewport';

export type { SlotFlow };

/** A child of a slot: its id and rectangle on the canvas. */
export interface DropChild {
  readonly id: string;
  readonly rect: Rect;
}

/** A slot of a materialized marking, in canvas units: where a dropped marking can go. */
export interface DropSlot {
  /** The materialized marking that owns the slot. */
  readonly parentId: string;
  /** The slot's id (`slotKey`; the empty key for the only slot that has none). */
  readonly slot: string;
  readonly box: Rect;
  readonly flow: SlotFlow;
  /** The children in the order of the siblings (the array order). */
  readonly children: readonly DropChild[];
  /** How deep the owner is in the stored tree: the innermost slot wins. */
  readonly depth: number;
}

/** An observation marking that can take a dropped marking as its child, in canvas units. */
export interface DropObservation {
  readonly id: string;
  readonly rect: Rect;
}

/** The insertion line, in canvas units. */
export interface DropLine {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** Where the dragged marking would go if released now. */
export type StructuralTarget =
  | {
      readonly kind: 'slot';
      readonly parentId: string;
      readonly slot: string;
      /** The position among the slot's other children (the dragged one does not count). */
      readonly insertAt: number;
      readonly box: Rect;
      /** `null` in a slot with no order (`none`): it only lights up. */
      readonly line: DropLine | null;
    }
  | { readonly kind: 'observation'; readonly parentId: string; readonly rect: Rect }
  /**
   * The marking's own parent cannot take a drop (hidden, no drop slots, hidden slot) and nothing else applies: the
   * release keeps the stored parent and slot. It lights nothing.
   */
  | { readonly kind: 'keep' }
  | null;

/**
 * The dragged marking's own stored parent, read when the drag starts (#3248, decision 7): it is the target before
 * the geometry, so a nudge does not drop the structure.
 */
export interface DropOwnParent {
  readonly id: string;
  /** The stored slot (the empty key for the only slot that has none); `null` for an observation parent. */
  readonly slot: string | null;
  /** The parent's rectangle, in canvas units. */
  readonly rect: Rect;
  /** The dragged marking's current index among the slot's other children (0 for an observation parent). */
  readonly index: number;
  /** Is the parent among the drop owners (and its stored slot among the drop slots)? */
  readonly takesDrop: boolean;
}

export interface StructuralDropInput {
  readonly slots: readonly DropSlot[];
  readonly observations: readonly DropObservation[];
  /** The dragged marking and its descendants: never a target. */
  readonly excluded: ReadonlySet<string>;
  readonly draggedId: string;
  /** The pointer, in canvas units. */
  readonly point: Point;
  /** The dragged marking's rectangle where it would land, in canvas units. */
  readonly dropped: Rect;
  /** `ABSORB_TOLERANCE` in canvas units. */
  readonly tolerance: number;
  /** The dragged marking's own stored parent; absent for a loose marking and for the Palette's drop. */
  readonly own?: DropOwnParent | null;
}

const areaOf = (r: Rect): number => r.width * r.height;

/** The rectangle grown by `by` on every side. */
const grown = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  width: r.width + 2 * by,
  height: r.height + 2 * by,
});

/** The innermost slot under the pointer: the deepest owner, then the smallest box. */
function innermostSlot(input: StructuralDropInput): DropSlot | null {
  let best: DropSlot | null = null;
  for (const slot of input.slots) {
    if (input.excluded.has(slot.parentId) || !pointInRect(input.point, slot.box))
      continue;
    if (
      best === null ||
      slot.depth > best.depth ||
      (slot.depth === best.depth && areaOf(slot.box) < areaOf(best.box))
    ) {
      best = slot;
    }
  }
  return best;
}

/** The smallest observation marking that holds the dropped rectangle, within the tolerance. */
function innermostObservation(input: StructuralDropInput): DropObservation | null {
  let best: DropObservation | null = null;
  for (const observation of input.observations) {
    if (input.excluded.has(observation.id)) continue;
    if (!containsRect(grown(observation.rect, input.tolerance), input.dropped)) continue;
    if (best === null || areaOf(observation.rect) < areaOf(best.rect)) best = observation;
  }
  return best;
}

/** Does the flow run along the horizontal axis (a row, or a grid that fills rows)? */
const runsAlongX = (flow: SlotFlow): boolean =>
  flow.type === 'row' || (flow.type === 'grid' && flow.orientation === 'vertical');

/** Does the array order run from the end to the start of the main axis (`reverse`, composed with rtl)? */
function runsBackwards(flow: SlotFlow): boolean {
  return flow.reverse !== (flow.rtl && runsAlongX(flow));
}

const center = (r: Rect, axis: 'x' | 'y'): number =>
  axis === 'x' ? r.x + r.width / 2 : r.y + r.height / 2;

const transpose = (r: Rect): Rect => ({
  x: r.y,
  y: r.x,
  width: r.height,
  height: r.width,
});

/**
 * Does a child of a grid come before the point in the reading order? A line entirely before it does; one
 * entirely after it does not; one that holds it compares along the line. `lineBack` runs the lines from the end,
 * `alongBack` the children within a line.
 */
function precedesInGrid(
  kid: Rect,
  at: Point,
  lineBack: boolean,
  alongBack: boolean,
): boolean {
  const end = kid.y + kid.height;
  if (lineBack ? kid.y >= at.y : end <= at.y) return true;
  if (lineBack ? end <= at.y : kid.y > at.y) return false;
  const c = center(kid, 'x');
  return alongBack ? c > at.x : c < at.x;
}

/** How many children come before the point in the reading order of a grid. */
function gridBefore(kids: readonly DropChild[], point: Point, flow: SlotFlow): number {
  const vertical = flow.orientation === 'vertical';
  const at = vertical ? point : { x: point.y, y: point.x };
  return kids.filter(({ rect }) =>
    precedesInGrid(
      vertical ? rect : transpose(rect),
      at,
      vertical ? false : flow.rtl,
      vertical ? flow.rtl : false,
    ),
  ).length;
}

/** Where the dropped marking goes among the slot's other children, along the slot's main axis. */
function insertIndex(slot: DropSlot, point: Point, draggedId: string): number {
  const kids = slot.children.filter((child) => child.id !== draggedId);
  const { flow } = slot;
  if (flow.type === 'none') return kids.length;
  if (flow.type === 'grid') {
    const before = gridBefore(kids, point, flow);
    return flow.reverse ? kids.length - before : before;
  }
  const axis = flow.type === 'row' ? 'x' : 'y';
  const at = point[axis];
  const backwards = runsBackwards(flow);
  return kids.filter(({ rect }) => {
    const c = center(rect, axis);
    return backwards ? c > at : c < at;
  }).length;
}

/** Do two rectangles share part of the vertical axis (are they on the same line of a grid)? */
const shareLine = (a: Rect, b: Rect): boolean =>
  a.y < b.y + b.height && b.y < a.y + a.height;

/** Where the line goes along the main axis, between `prev` and `next` (either may be missing) or at the slot's start. */
function lineX(
  box: Rect,
  prev: Rect | undefined,
  next: Rect | undefined,
  back: boolean,
): number {
  const trailing = (r: Rect): number => (back ? r.x : r.x + r.width);
  const leading = (r: Rect): number => (back ? r.x + r.width : r.x);
  if (prev && next && shareLine(prev, next)) return (trailing(prev) + leading(next)) / 2;
  if (prev) return trailing(prev);
  if (next) return leading(next);
  return back ? box.x + box.width : box.x;
}

/** The line across the slot at the boundary between `prev` and `next`, as a vertical line (x constant). */
function verticalLine(
  box: Rect,
  prev: Rect | undefined,
  next: Rect | undefined,
  back: boolean,
): DropLine {
  const x = lineX(box, prev, next, back);
  const span = prev ?? next ?? box;
  return { x1: x, y1: span.y, x2: x, y2: span.y + span.height };
}

/** The insertion line at `insertAt` among the other children, or `null` in a slot with no order. */
function insertionLine(
  slot: DropSlot,
  draggedId: string,
  insertAt: number,
): DropLine | null {
  const { flow } = slot;
  if (flow.type === 'none') return null;
  const kids = slot.children.filter((child) => child.id !== draggedId);
  const alongX = runsAlongX(flow);
  const place = (r: Rect | undefined): Rect | undefined =>
    r === undefined ? undefined : alongX ? r : transpose(r);
  const line = verticalLine(
    alongX ? slot.box : transpose(slot.box),
    place(kids[insertAt - 1]?.rect),
    place(kids[insertAt]?.rect),
    runsBackwards(flow),
  );
  return alongX ? line : { x1: line.y1, y1: line.x1, x2: line.y2, y2: line.x2 };
}

function slotTarget(
  input: StructuralDropInput,
  slot: DropSlot,
  insertAt: number,
): StructuralTarget {
  return {
    kind: 'slot',
    parentId: slot.parentId,
    slot: slot.slot,
    insertAt,
    box: slot.box,
    line: insertionLine(slot, input.draggedId, insertAt),
  };
}

/**
 * The target on the marking's own parent (decision 5), when the dropped rectangle overlaps it with a positive area:
 * its own slot at the current index, or the observation parent. `null` when it does not apply.
 */
function ownParentTarget(input: StructuralDropInput): StructuralTarget {
  const { own } = input;
  if (!own || !own.takesDrop || !rectsOverlap(input.dropped, own.rect)) return null;
  if (own.slot === null) {
    // A smaller observation marking nested in the own parent that holds the rectangle wins (today's rule), or the
    // child could never reach it.
    const holder = innermostObservation(input);
    if (holder !== null && areaOf(holder.rect) < areaOf(own.rect)) return null;
    return { kind: 'observation', parentId: own.id, rect: own.rect };
  }
  const slot = input.slots.find((s) => s.parentId === own.id && s.slot === own.slot);
  return slot === undefined ? null : slotTarget(input, slot, own.index);
}

/**
 * The target of the dragged marking (decision 4 of #3248), the first that applies:
 * 1. the innermost slot under the pointer, with the index nearest the pointer along its main axis;
 * 2. the marking's own stored parent, when the dropped rectangle overlaps it (its own slot, at its current index);
 * 3. the innermost observation marking that holds the dropped rectangle within the tolerance;
 * 4. `keep`, when the own parent cannot take a drop;
 * 5. none (the marking is released loose).
 */
export function structuralDropTarget(input: StructuralDropInput): StructuralTarget {
  const slot = innermostSlot(input);
  if (slot !== null)
    return slotTarget(input, slot, insertIndex(slot, input.point, input.draggedId));
  const own = ownParentTarget(input);
  if (own !== null) return own;
  const observation = innermostObservation(input);
  if (observation !== null) {
    return { kind: 'observation', parentId: observation.id, rect: observation.rect };
  }
  return keepsParent(input) ? { kind: 'keep' } : null;
}

/** Does the marking keep its stored parent because that parent cannot take a drop (or lost its slot)? */
function keepsParent({ own, slots }: StructuralDropInput): boolean {
  if (!own) return false;
  if (!own.takesDrop) return true;
  return (
    own.slot !== null && !slots.some((s) => s.parentId === own.id && s.slot === own.slot)
  );
}

// ---------------------------------------------------------------------------
// What the controller feeds it

/** The flows of the slots of a drawing, kept while the drawing (the same object) lives. */
const flowsCache = new WeakMap<ComponentDrawing, ReadonlyMap<string, SlotFlow>>();

function flowsOf(
  project: Project,
  catalog: ComponentCatalog,
  drawing: ComponentDrawing,
): ReadonlyMap<string, SlotFlow> {
  const known = flowsCache.get(drawing);
  if (known !== undefined) return known;
  const flows = slotFlows(project, catalog, drawing.markingId);
  flowsCache.set(drawing, flows);
  return flows;
}

const PLAIN_FLOW: SlotFlow = {
  type: 'none',
  reverse: false,
  rtl: false,
  orientation: 'vertical',
};

/** How many stored ancestors a marking has. */
function depthOf(byId: ReadonlyMap<string, Marking>, marking: Marking): number {
  let depth = 0;
  let parentId = marking.parentId;
  while (parentId !== null && depth < byId.size) {
    parentId = byId.get(parentId)?.parentId ?? null;
    depth += 1;
  }
  return depth;
}

function placementOfSpace(project: Project, containerId: string | null): Placement {
  if (containerId === null) return IDENTITY_PLACEMENT;
  return (
    projectIndex(project).containers.get(containerId)?.placement ?? IDENTITY_PLACEMENT
  );
}

/** What narrows the slots a drop can use. */
export interface DropSlotOptions {
  /** The visibility of each marking: a hidden one is no target. */
  readonly visibility?: ReadonlyMap<string, MarkingVisibility>;
  /** Only the slots of this marking (the Palette drop already knows the owner). */
  readonly only?: string;
}

/** The owners a drop can go into: solid (never floating or decorative: `setMarkingParent` refuses them) and shown. */
function canTakeDrop(
  owner: Marking | undefined,
  visibility: ReadonlyMap<string, MarkingVisibility> | undefined,
): owner is Marking {
  return (
    owner !== undefined &&
    !owner.floating &&
    !owner.decorative &&
    visibility?.get(owner.id) !== 'hidden'
  );
}

/** The side, in component units, a drop takes for a slot its `hug` left with no width or no height. */
const EMPTY_SLOT_SIDE = 48;

/** One axis of an empty slot's drop box: `side` wide around where it is, kept inside the owner. */
function openSpan(at: number, side: number, from: number, length: number) {
  const size = Math.min(side, length);
  const start = Math.max(from, Math.min(at - side / 2, from + length - size));
  return { start, size };
}

/**
 * The box a drop sees, in image pixels. An empty `hug` slot has no width or no height (the top app bar's
 * `actions`), so no pointer position would be over it: that axis gets a size, inside the owner.
 */
function dropBoxOf(box: Rect, owner: Rect, side: number): Rect {
  const x =
    box.width > 0
      ? { start: box.x, size: box.width }
      : openSpan(box.x, side, owner.x, owner.width);
  const y =
    box.height > 0
      ? { start: box.y, size: box.height }
      : openSpan(box.y, side, owner.y, owner.height);
  return { x: x.start, y: y.start, width: x.size, height: y.size };
}

/**
 * The slots the drawings show, in canvas units: the boxes the drawn scene gives (a hidden slot is no target)
 * and the children each one holds. A marking that draws in screen pixels has no slot to drop on.
 */
export function dropSlotsOf(
  project: Project,
  catalog: ComponentCatalog,
  drawings: ReadonlyMap<string, ComponentDrawing>,
  options: DropSlotOptions = {},
): readonly DropSlot[] {
  const { markings } = projectIndex(project);
  const out: DropSlot[] = [];
  const candidates =
    options.only === undefined
      ? drawings.values()
      : [drawings.get(options.only)].filter((d) => d !== undefined);
  for (const drawing of candidates) {
    const owner = markings.get(drawing.markingId);
    if (!canTakeDrop(owner, options.visibility) || drawing.slots.length === 0) continue;
    const placement = placementOfSpace(project, owner.containerId);
    const flows = flowsOf(project, catalog, drawing);
    const depth = depthOf(markings, owner);
    const side = EMPTY_SLOT_SIDE * effectiveDensity(project, owner.containerId);
    for (const slot of drawing.slots) {
      if (slot.hidden) continue;
      out.push({
        parentId: owner.id,
        slot: slot.id,
        box: markingCanvasRect(placement, dropBoxOf(slot.box, owner.rect, side)),
        flow: flows.get(slot.id) ?? PLAIN_FLOW,
        depth,
        children: slot.children.flatMap((id) => {
          const child = markings.get(id);
          return child === undefined
            ? []
            : [{ id, rect: markingCanvasRect(placement, child.rect) }];
        }),
      });
    }
  }
  return out;
}

/**
 * The observation markings that can take a dropped marking: solid ones (not floating or decorative) whose type
 * draws nothing, and shown. `materialized` is the set of materialized markings.
 */
export function dropObservationsOf(
  project: Project,
  materialized: ReadonlySet<string>,
  visibility?: ReadonlyMap<string, MarkingVisibility>,
): readonly DropObservation[] {
  return project.markings.flatMap((m) =>
    !canTakeDrop(m, visibility) || materialized.has(m.id)
      ? []
      : [{ id: m.id, rect: markingCanvasRectOf(project, m) }],
  );
}

/** What a single drag of a materialized marking can drop on: computed once, when the drag starts. */
export interface StructuralContext {
  readonly slots: readonly DropSlot[];
  readonly observations: readonly DropObservation[];
  /** The dragged marking and its descendants: never a target. */
  readonly excluded: ReadonlySet<string>;
  /** The dragged marking's own stored parent; `null` for a loose marking. */
  readonly own: DropOwnParent | null;
}

/** The own slot of `marking` in a materialized `parent`: where it stays, and whether that slot can take a drop. */
function ownSlotOf(
  marking: Marking,
  parent: Marking,
  rect: Rect,
  drawings: ReadonlyMap<string, ComponentDrawing>,
  slots: readonly DropSlot[],
): DropOwnParent {
  // The slot the drawing puts it in: a child stored with no slot sits in the component's only slot.
  const drawn = drawings
    .get(parent.id)
    ?.slots.find((s) => s.children.includes(marking.id));
  const key = drawn?.id ?? marking.slot ?? '';
  const slot = slots.find((s) => s.parentId === parent.id && s.slot === key);
  // A slot that does not list the marking is not its slot (the layout would put it elsewhere): keep, never reorder.
  const at = slot?.children.findIndex((c) => c.id === marking.id) ?? -1;
  return { id: parent.id, slot: key, rect, index: Math.max(at, 0), takesDrop: at >= 0 };
}

/** The own parent of `marking` as the drop sees it: where it stays, and whether it can take a drop. */
function ownParentOf(
  project: Project,
  marking: Marking,
  materialized: ReadonlySet<string>,
  drawings: ReadonlyMap<string, ComponentDrawing>,
  targets: Pick<StructuralContext, 'slots' | 'observations'>,
): DropOwnParent | null {
  const parent =
    marking.parentId === null
      ? undefined
      : projectIndex(project).markings.get(marking.parentId);
  if (parent === undefined) return null;
  const rect = markingCanvasRectOf(project, parent);
  if (materialized.has(parent.id)) {
    return ownSlotOf(marking, parent, rect, drawings, targets.slots);
  }
  const takesDrop = targets.observations.some((o) => o.id === parent.id);
  return { id: parent.id, slot: null, rect, index: 0, takesDrop };
}

/**
 * The context of dragging `markingId`, or `null` when its parent is not chosen by a drop: an observation marking
 * (its parent comes from the geometry) and a floating one (outside the tree). The slots and the markings are the
 * ones of the project when the drag starts: only the dragged marking moves, and it is excluded.
 */
export function structuralContext(
  project: Project,
  catalog: ComponentCatalog,
  drawings: ReadonlyMap<string, ComponentDrawing>,
  markingId: string,
  visibility?: ReadonlyMap<string, MarkingVisibility>,
): StructuralContext | null {
  const marking = projectIndex(project).markings.get(markingId);
  const materialized = materializedIds(project);
  if (marking === undefined || marking.floating || !materialized.has(markingId))
    return null;
  const slots = dropSlotsOf(project, catalog, drawings, { visibility });
  const observations = dropObservationsOf(project, materialized, visibility);
  return {
    slots,
    observations,
    excluded: new Set([markingId, ...descendantIds(project, markingId)]),
    own: ownParentOf(project, marking, materialized, drawings, { slots, observations }),
  };
}

/**
 * The target as `setMarkingParent` takes it: `null` for none (the marking is released loose) and `undefined` for
 * `keep` (the plain move, which keeps the stored parent and slot).
 */
export function parentTargetOf(
  target: StructuralTarget,
): { parentId: string; slot?: string; index?: number } | null | undefined {
  if (target === null) return null;
  if (target.kind === 'keep') return undefined;
  if (target.kind === 'observation') return { parentId: target.parentId };
  return { parentId: target.parentId, slot: target.slot, index: target.insertAt };
}

/** Do two targets light up the same thing (so the signal is not written again)? */
export function sameTarget(a: StructuralTarget, b: StructuralTarget): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === 'keep' || b.kind === 'keep') return a.kind === b.kind;
  if (a.kind !== b.kind || a.parentId !== b.parentId) return false;
  if (a.kind === 'observation' || b.kind === 'observation') return true;
  return a.slot === b.slot && a.insertAt === b.insertAt;
}
