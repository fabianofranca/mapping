import type { CopyIds, CopyOptions } from './clipboard';
import {
  boundingBox,
  containsRect,
  fromCanvasPoint,
  imageCanvasRect,
  imagePixelRect,
  translateRect,
} from './geometry';
import { slotForPlacement, type PlacementSlot } from './components/slots';
import { creationParents } from './creationRule';
import { fail } from './errors';
import { relocatedMarkings, settleFrom } from './hierarchySettle';
import { addLayer } from './layers';
import { materializedIds } from './nature';
import { projectIndex } from './projectIndex';
import { withoutSlot } from './settleStructure';
import {
  spaceKey,
  type CopyRef,
  type CopySnapshot,
  type CopySpace,
} from './copySnapshot';
import {
  fits,
  placeBeside,
  placeInContainer,
  placeInParent,
  placeInSlot,
  placeOnCanvas,
  type PastePoint,
} from './pastePlacement';
import { containersOfPage, requirePage } from './spaces';
import { findSpecType } from './specLookup';
import type {
  Annotation,
  JsonValue,
  Marking,
  Project,
  ProjectContainer,
  Rect,
  TypedValues,
} from './types';

// The paste of a copy (stage #3249, decisions 6, 7 and 11): new markings with new ids from a `CopySnapshot`, placed
// in the target's space and structured by the sibling rule or the creation rule. One project change. Pure.

/**
 * Where a paste lands. `canvas`: nothing selected, the canvas of the open page, centered on `point` (canvas units).
 * `container`: inside it, centered on `point` (canvas units) when the point is inside, else on its center.
 * `marking`: what the marking is decides (decision 4): inside the slot of a materialized marking that accepts every
 * root of the copy, inside an observation marking that contains others and has room for the copy (centered on `point`,
 * canvas units, when it is inside the marking, else on the marking's center), or beside it, as its sibling.
 */
export type PasteTarget =
  | { readonly kind: 'canvas'; readonly pageId: string; readonly point: PastePoint }
  | {
      readonly kind: 'container';
      readonly containerId: string;
      readonly point: PastePoint | null;
    }
  | {
      readonly kind: 'marking';
      readonly markingId: string;
      readonly point?: PastePoint | null;
    };

export interface PasteOptions extends CopyOptions {
  /**
   * The slot ids a materialized parent's component declares (`null`: unknown). With it, the sibling rule falls
   * back to the creation rule when the target's stored slot is not one of them (`slot-missing`).
   */
  readonly slotsOf?: (p: Project, parentId: string) => readonly string[] | null;
  /**
   * The slots of a materialized marking as `slotForPlacement` reads them: `accepts`, `max` and `visible` (a hidden
   * slot is no candidate). `null`: unknown. Without it a paste on a materialized marking goes beside it.
   */
  readonly slotsFor?: (p: Project, parentId: string) => readonly PlacementSlot[] | null;
}

export interface PasteResult {
  readonly project: Project;
  /** The pasted roots, in the order of the copy: they become the selection. */
  readonly roots: readonly CopyRef[];
}

/** Which stored parents a copy placed beside a marking may take from it. */
export type KeepRule = 'materialized' | 'any';

/** The copies, ready to insert: the markings grouped by root, with new ids. */
interface Copies {
  readonly blocks: readonly { readonly rootId: string; readonly markings: Marking[] }[];
  readonly annotations: readonly Annotation[];
}

/** The table rows of typed values get new ids (references to the originals stay as they are). */
function withNewRowIds(values: TypedValues | null, ids: CopyIds): TypedValues | null {
  if (values === null) return null;
  const fresh = (v: JsonValue): JsonValue => {
    if (
      !Array.isArray(v) ||
      !v.every((r) => typeof r === 'object' && r !== null && '_id' in r)
    ) {
      return v;
    }
    return v.map((row) => ({
      ...(row as { readonly [k: string]: JsonValue }),
      _id: ids.newId(),
    }));
  };
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fresh(v)]));
}

/** The free layers the copy used that no longer exist are recreated (decision 1); a missing specialization type refuses. */
function withLayers(p: Project, snapshot: CopySnapshot): Project {
  let next = p;
  for (const a of snapshot.annotations) {
    if (a.type !== null && findSpecType(p, a.type) === null) fail('spec-missing', a.id);
  }
  for (const layer of snapshot.layers) {
    if (next.layers.some((l) => l.id === layer.id)) continue;
    if (layer.spec !== null) fail('spec-missing', layer.id);
    next = addLayer(next, { id: layer.id, name: layer.name, color: layer.color });
  }
  return next;
}

/** The copy of an annotation, with the new ids of its marking, owner, entries and rows. */
function copiedAnnotation(
  a: Annotation,
  marking: ReadonlyMap<string, string>,
  annotation: ReadonlyMap<string, string>,
  ids: CopyIds,
): Annotation {
  return {
    ...a,
    id: annotation.get(a.id) as string,
    markingId: marking.get(a.markingId) as string,
    parentAnnotationId: annotation.get(a.parentAnnotationId ?? '') ?? null,
    entries: a.entries.map((e) => ({ ...e, id: ids.newId() })),
    values: withNewRowIds(a.values, ids),
  };
}

/**
 * The copy of a marking: the new id and parent, no `source`, and an anchor only when it points inside the copy
 * (one that points outside would tie the copy to the original).
 */
function copiedMarking(
  m: Marking,
  roots: ReadonlySet<string>,
  marking: ReadonlyMap<string, string>,
): Marking {
  const { anchor, ...rest } = m;
  const inside = anchor != null && marking.has(anchor.to);
  return {
    ...rest,
    ...(inside && anchor
      ? { anchor: { ...anchor, to: marking.get(anchor.to) as string } }
      : {}),
    id: marking.get(m.id) as string,
    parentId: roots.has(m.id) ? null : (marking.get(m.parentId ?? '') ?? null),
    source: null,
  };
}

/** The markings of each root (it and its subtree), in the order the copy holds them. */
function blocksOf(snapshot: CopySnapshot): Map<string, Marking[]> {
  const byId = new Map(snapshot.markings.map((m) => [m.id, m] as const));
  const roots = new Set(snapshot.roots.map((r) => r.id));
  const rootOf = new Map<string, string | null>();
  const find = (m: Marking): string | null => {
    const known = rootOf.get(m.id);
    if (known !== undefined) return known;
    const parent = m.parentId === null ? undefined : byId.get(m.parentId);
    const root = roots.has(m.id) ? m.id : parent ? find(parent) : null;
    rootOf.set(m.id, root);
    return root;
  };
  const blocks = new Map<string, Marking[]>(snapshot.roots.map((r) => [r.id, []]));
  for (const m of snapshot.markings) blocks.get(find(m) ?? '')?.push(m);
  return blocks;
}

/** The copies of the converted markings and of the annotations, with new ids. */
function copiesOf(
  placed: readonly Marking[],
  snapshot: CopySnapshot,
  ids: CopyIds,
): Copies {
  const rootIds = new Set(snapshot.roots.map((r) => r.id));
  const marking = new Map(placed.map((m) => [m.id, ids.newId()] as const));
  const annotation = new Map(
    snapshot.annotations.map((a) => [a.id, ids.newId()] as const),
  );
  const byId = new Map(placed.map((m) => [m.id, m] as const));
  const members = blocksOf(snapshot);
  const blocks = snapshot.roots.map((r) => ({
    rootId: marking.get(r.id) as string,
    markings: (members.get(r.id) ?? []).map((m) =>
      copiedMarking(byId.get(m.id) as Marking, rootIds, marking),
    ),
  }));
  return {
    blocks,
    annotations: snapshot.annotations.map((a) =>
      copiedAnnotation(a, marking, annotation, ids),
    ),
  };
}

// ---------------------------------------------------------------------------------------
// Conversion and placement

interface Landing {
  readonly containerId: string | null;
  readonly pageId: string | null;
}

/** The space the paste lands in, and the marking it lands beside (`null` unless the target is a marking). */
function landingOf(
  p: Project,
  target: PasteTarget,
): { readonly landing: Landing; readonly beside: Marking | null } {
  const index = projectIndex(p);
  if (target.kind === 'canvas') {
    requirePage(p, target.pageId);
    return { landing: { containerId: null, pageId: target.pageId }, beside: null };
  }
  if (target.kind === 'container') {
    if (!index.containers.has(target.containerId)) fail('not-found', target.containerId);
    return { landing: { containerId: target.containerId, pageId: null }, beside: null };
  }
  const marking =
    index.markings.get(target.markingId) ?? fail('not-found', target.markingId);
  return {
    landing: { containerId: marking.containerId, pageId: marking.pageId },
    beside: marking,
  };
}

/** A huge container pixel size: the paste measures the copy in the target container without the clamp that fits it in. */
const UNBOUNDED = 1_000_000;

/** The project the conversion reads: the snapshot's markings and spaces, and the target container without bounds. */
function sourceProject(p: Project, snapshot: CopySnapshot, landing: Landing): Project {
  const records = snapshot.spaces.flatMap((s) => (s.container ? [s.container] : []));
  const known = new Set(records.map((c) => c.id));
  const live = p.containers
    .filter((c) => !known.has(c.id))
    .map((c) =>
      c.id === landing.containerId ? { ...c, width: UNBOUNDED, height: UNBOUNDED } : c,
    );
  return { ...p, containers: [...records, ...live], markings: snapshot.markings };
}

/** Does the live container keep the pixels it had when the copy was made (an image replaced at another size does not)? */
function sameUnits(p: Project, from: CopySpace, landing: Landing): boolean {
  if (landing.containerId === null || from.container === null) return true;
  const live = projectIndex(p).containers.get(landing.containerId);
  return (
    live !== undefined &&
    live.width === from.container.width &&
    live.height === from.container.height &&
    live.placement.scale === from.container.placement.scale
  );
}

/** The copied markings in the units of the landing space, still at the place they came from. */
function convertedMarkings(
  p: Project,
  snapshot: CopySnapshot,
  landing: Landing,
  options: PasteOptions,
): Marking[] {
  const from = snapshot.spaces[0];
  if (from === undefined) return [...snapshot.markings];
  if (spaceKey(from) === spaceKey(landing) && sameUnits(p, from, landing)) {
    return snapshot.markings.map((m) => ({ ...m, ...landing }));
  }
  const ids = new Set(snapshot.markings.map((m) => m.id));
  if (spaceKey(from) !== spaceKey(landing)) {
    return relocatedMarkings(sourceProject(p, snapshot, landing), ids, landing, options);
  }
  // The same container, now in other units: through the canvas, from the record of the copy to the live container.
  const page = { containerId: null, pageId: (from.container as ProjectContainer).pageId };
  const onCanvas = relocatedMarkings(
    sourceProject(p, snapshot, page),
    ids,
    page,
    options,
  );
  const unbounded = p.containers.map((c) =>
    c.id === landing.containerId ? { ...c, width: UNBOUNDED, height: UNBOUNDED } : c,
  );
  return relocatedMarkings(
    { ...p, containers: unbounded, markings: onCanvas },
    ids,
    landing,
    options,
  );
}

/** The rectangles of the siblings of `target` (and, on the canvas, of the page's containers) that a block beside it must avoid. */
function besideObstacles(p: Project, target: Marking): Rect[] {
  const siblings = p.markings
    .filter(
      (m) =>
        m.id !== target.id &&
        !m.floating &&
        m.containerId === target.containerId &&
        m.pageId === target.pageId &&
        m.parentId === target.parentId,
    )
    .map((m) => m.rect);
  if (target.containerId !== null) return siblings;
  const screens = containersOfPage(p, target.pageId ?? undefined).map((c) =>
    imageCanvasRect(c, c.placement),
  );
  return [...siblings, ...screens];
}

/** The area a block beside `target` stays in: its parent's rectangle, else the container, else the unbounded canvas. */
function besideArea(p: Project, target: Marking): Rect | null {
  const index = projectIndex(p);
  const parent =
    target.parentId === null ? undefined : index.markings.get(target.parentId);
  if (parent) return parent.rect;
  const container =
    target.containerId === null ? undefined : index.containers.get(target.containerId);
  return container ? imagePixelRect(container) : null;
}

// ---------------------------------------------------------------------------------------
// What a marking target makes of the paste (decision 4)

/** Where a root enters a slot: the slot stored on it (`undefined` for a single slot) and what it goes after in the array. */
interface SlotEntry {
  readonly slot: string | undefined;
  /** The last child of the slot, or the slot's host when it is empty. */
  readonly anchor: string;
}

/** What the target marking makes of the paste: beside it (CP1), inside an observation marking, or into slots (one entry per root). */
type Receive =
  | { readonly kind: 'beside' }
  | { readonly kind: 'inside' }
  | { readonly kind: 'slot'; readonly entries: readonly SlotEntry[] };

const BESIDE: Receive = { kind: 'beside' };

/** The type of each root of the copy, in order; `null` when a root is not a materialized one (it has no slot to take). */
function rootTypes(p: Project, snapshot: CopySnapshot): string[] | null {
  const own = { ...p, annotations: snapshot.annotations };
  const materialized = materializedIds(own);
  const types: string[] = [];
  for (const root of snapshot.roots) {
    if (!materialized.has(root.id)) return null;
    const drawn = snapshot.annotations.find(
      (a) =>
        a.markingId === root.id &&
        a.type !== null &&
        a.values !== null &&
        findSpecType(own, a.type)?.type.component !== undefined,
    );
    if (!drawn?.type) return null;
    types.push(drawn.type.typeId);
  }
  return types;
}

/** The slot a child with no stored `slot` is in: the placement's pick for its type, with no geometry (as the layout reads it). */
function unstoredSlot(
  index: ReturnType<typeof projectIndex>,
  slots: readonly PlacementSlot[],
  childId: string,
): string | undefined {
  const drawn = (index.annotationsByMarking.get(childId) ?? []).find(
    (a) => a.type !== null && a.values !== null,
  );
  const placed = slotForPlacement(slots, { typeId: drawn?.type?.typeId });
  return placed.ok ? placed.id : undefined;
}

/** How many children each slot of `host` has and the last of each (a single slot is never stored on its children). */
function slotChildren(
  p: Project,
  host: Marking,
  slots: readonly PlacementSlot[],
): { counts: Map<string, number>; last: Map<string, string> } {
  const sole = slots.length === 1 ? (slots[0] as PlacementSlot).id : undefined;
  const index = projectIndex(p);
  const counts = new Map<string, number>();
  const last = new Map<string, string>();
  for (const child of index.children.get(host.id) ?? []) {
    if (child.decorative) continue;
    const id = child.slot ?? sole ?? unstoredSlot(index, slots, child.id);
    if (id === undefined) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
    last.set(id, child.id);
  }
  return { counts, last };
}

/** The slot a root of type `typeId` takes (counting it in `counts`), or `null` when no visible slot accepts it and has room. */
function nextEntry(
  host: Marking,
  slots: readonly PlacementSlot[],
  typeId: string,
  counts: Map<string, number>,
  last: ReadonlyMap<string, string>,
): SlotEntry | null {
  const chosen = slotForPlacement(slots, { typeId, counts });
  if (!chosen.ok || chosen.basis !== 'accepts') return null;
  counts.set(chosen.id, (counts.get(chosen.id) ?? 0) + 1);
  return {
    slot: slots.length === 1 ? undefined : chosen.id,
    anchor: last.get(chosen.id) ?? host.id,
  };
}

/**
 * The slot each root goes into when every root is materialized and finds a visible slot that accepts its type and is
 * not full (`slotForPlacement`, counting the roots already given a place; its fallbacks do not count), else `null`.
 */
function slotEntries(
  p: Project,
  snapshot: CopySnapshot,
  host: Marking,
  options: PasteOptions,
): SlotEntry[] | null {
  const slots = options.slotsFor?.(p, host.id) ?? null;
  const types = rootTypes(p, snapshot);
  if (slots === null || slots.length === 0 || types === null) return null;
  const { counts, last } = slotChildren(p, host, slots);
  const entries: SlotEntry[] = [];
  for (const typeId of types) {
    const entry = nextEntry(host, slots, typeId, counts, last);
    if (entry === null) return null;
    entries.push(entry);
  }
  return entries;
}

/** Does the marking have a child: a marking, or on the canvas a container it wraps? */
function containsOthers(p: Project, marking: Marking): boolean {
  const index = projectIndex(p);
  if ((index.children.get(marking.id) ?? []).length > 0) return true;
  return (
    marking.containerId === null &&
    (index.containersByParent.get(marking.id) ?? []).length > 0
  );
}

/** What a marking target makes of a copy whose box (in the target's space) is `box`. */
function receiving(
  p: Project,
  snapshot: CopySnapshot,
  target: Marking | null,
  box: Rect,
  options: PasteOptions,
): Receive {
  if (target === null || target.floating || target.decorative) return BESIDE;
  if (materializedIds(p).has(target.id)) {
    const entries = slotEntries(p, snapshot, target, options);
    return entries === null ? BESIDE : { kind: 'slot', entries };
  }
  return containsOthers(p, target) && fits(box, target.rect)
    ? { kind: 'inside' }
    : BESIDE;
}

/** What a block inside `parent` must not overlap: its children and, on the canvas, the page's containers (owner's answer P4). */
function insideObstacles(p: Project, parent: Marking): Rect[] {
  const children = (projectIndex(p).children.get(parent.id) ?? [])
    .filter((m) => !m.floating)
    .map((m) => m.rect);
  if (parent.containerId !== null) return children;
  const screens = containersOfPage(p, parent.pageId ?? undefined).map((c) =>
    imageCanvasRect(c, c.placement),
  );
  return [...children, ...screens];
}

/** The paste point, in the units of the marking's space (`null`: none given). */
function pointIn(
  p: Project,
  marking: Marking,
  point: PastePoint | null | undefined,
): PastePoint | null {
  if (point == null) return null;
  const container =
    marking.containerId === null
      ? undefined
      : projectIndex(p).containers.get(marking.containerId);
  return container ? fromCanvasPoint(container.placement, point) : point;
}

/** The corner of the block for a marking target, by what the marking makes of the paste. */
function markingCorner(
  p: Project,
  target: Extract<PasteTarget, { kind: 'marking' }>,
  marking: Marking,
  receive: Receive,
  size: { readonly width: number; readonly height: number },
): PastePoint {
  if (receive.kind === 'inside') {
    return placeInParent(
      size,
      pointIn(p, marking, target.point),
      marking.rect,
      insideObstacles(p, marking),
    );
  }
  if (receive.kind === 'slot') {
    const index = projectIndex(p);
    const anchor = index.markings.get((receive.entries[0] as SlotEntry).anchor);
    const container =
      marking.containerId === null
        ? undefined
        : index.containers.get(marking.containerId);
    return placeInSlot(
      size,
      anchor && anchor.id !== marking.id ? anchor.rect : null,
      marking.rect,
      container ? imagePixelRect(container) : null,
    );
  }
  return placeBeside({
    size,
    target: marking.rect,
    obstacles: besideObstacles(p, marking),
    area: besideArea(p, marking),
    inContainer: marking.containerId !== null,
  });
}

/** The top-left corner of the block (the box `size`) for the target. */
function cornerFor(
  p: Project,
  target: PasteTarget,
  beside: Marking | null,
  receive: Receive,
  size: { readonly width: number; readonly height: number },
): PastePoint {
  if (target.kind === 'marking') {
    return markingCorner(p, target, beside as Marking, receive, size);
  }
  if (target.kind === 'canvas') {
    const screens = containersOfPage(p, target.pageId).map((c) =>
      imageCanvasRect(c, c.placement),
    );
    return placeOnCanvas(size, target.point, screens);
  }
  const container = projectIndex(p).containers.get(target.containerId);
  const bounds = imagePixelRect(container as NonNullable<typeof container>);
  if (!fits(size, bounds)) fail('rect-out-of-image', target.containerId);
  const point =
    target.point === null
      ? null
      : fromCanvasPoint(
          (container as NonNullable<typeof container>).placement,
          target.point,
        );
  return placeInContainer(size, point, bounds);
}

/** The converted markings moved so that their box has its corner at the place the target gives; a container must hold them all. */
function placedMarkings(
  p: Project,
  target: PasteTarget,
  beside: Marking | null,
  receive: Receive,
  landing: Landing,
  converted: readonly Marking[],
): Marking[] {
  const box = boundingBox(converted.map((m) => m.rect)) as Rect;
  const corner = cornerFor(p, target, beside, receive, box);
  const dx = corner.x - box.x;
  const dy = corner.y - box.y;
  const container =
    landing.containerId === null
      ? undefined
      : projectIndex(p).containers.get(landing.containerId);
  return converted.map((m) => {
    const rect = translateRect(m.rect, dx, dy);
    if (container && !containsRect(imagePixelRect(container), rect))
      fail('rect-out-of-image', m.id);
    return { ...m, rect };
  });
}

// ---------------------------------------------------------------------------------------
// Structure (decision 7)

/** The stored parent (and slot) a pasted root takes from the target, and the marking it goes after in the array. */
interface Home {
  readonly parentId: string | null;
  readonly slot: string | undefined;
  readonly after: string;
}

/**
 * The copy of a materialized root takes a parent: the target's stored one, with its slot, when `keep`; otherwise
 * the creation rule gives it once. An observation root is left to the settle.
 */
function structuredRoot(
  next: Project,
  rootId: string,
  keep: Home | null,
  options: CopyOptions,
): Project {
  const root = projectIndex(next).markings.get(rootId) as Marking;
  if (!materializedIds(next).has(rootId)) return next;
  const parentId =
    keep === null ? (creationParents(next, [rootId]).get(rootId) ?? null) : keep.parentId;
  const slot =
    keep !== null
      ? keep.slot
      : parentId === null
        ? undefined
        : options.slotOf?.(
            {
              ...next,
              markings: next.markings.map((m) =>
                // The original's stored slot must not answer for the new parent: the geometry does.
                m.id === rootId ? withoutSlot({ ...m, parentId }) : m,
              ),
            },
            parentId,
            rootId,
          );
  const stored =
    slot === undefined ? withoutSlot({ ...root, parentId }) : { ...root, parentId, slot };
  return { ...next, markings: next.markings.map((m) => (m.id === rootId ? stored : m)) };
}

/** May a materialized copy placed beside `target` join the target's stored parent and slot (decision 7)? */
function joinsParent(
  p: Project,
  target: Marking,
  rule: KeepRule,
  options: PasteOptions,
): boolean {
  if (rule === 'any') return true;
  if (target.parentId === null) return false;
  const parent = projectIndex(p).markings.get(target.parentId);
  if (!parent || parent.floating || parent.decorative) return false;
  if (!materializedIds(p).has(parent.id)) return false;
  if (target.slot === undefined || options.slotsOf === undefined) return true;
  const slots = options.slotsOf(p, parent.id);
  return slots === null || slots.includes(target.slot);
}

/** The new roots that take a stored parent from the target, each with its parent, slot and place in the array. */
type Joining = ReadonlyMap<string, Home>;

/** Which new roots join the target's stored structure: the slot's children, or the siblings of a target in a list (decision 7). */
function joiningOf(
  p: Project,
  copies: Copies,
  beside: Marking | null,
  receive: Receive,
  rule: KeepRule,
  options: PasteOptions,
  nature: ReadonlySet<string>,
): Joining {
  const joining = new Map<string, Home>();
  if (beside === null || receive.kind === 'inside') return joining;
  if (receive.kind === 'slot') {
    copies.blocks.forEach((b, i) => {
      const entry = receive.entries[i] as SlotEntry;
      joining.set(b.rootId, {
        parentId: beside.id,
        slot: entry.slot,
        after: entry.anchor,
      });
    });
    return joining;
  }
  if (!joinsParent(p, beside, rule, options)) return joining;
  for (const b of copies.blocks) {
    if (nature.has(b.rootId)) {
      joining.set(b.rootId, {
        parentId: beside.parentId,
        slot: beside.slot,
        after: beside.id,
      });
    }
  }
  return joining;
}

/** The markings of the project with the copies in: the ones that join a parent right after the marking they go after, the rest at the end. */
function arranged(p: Project, copies: Copies, joining: Joining): Marking[] {
  const list = [...p.markings];
  const after = new Map<string, Marking[]>();
  for (const b of copies.blocks) {
    const home = joining.get(b.rootId);
    if (home) after.set(home.after, [...(after.get(home.after) ?? []), ...b.markings]);
  }
  for (const [anchor, group] of after) {
    const at = list.findIndex((m) => m.id === anchor);
    list.splice(at < 0 ? list.length : at + 1, 0, ...group);
  }
  const rest = copies.blocks.filter((b) => !joining.has(b.rootId));
  return [...list, ...rest.flatMap((b) => b.markings)];
}

/** The project with the copies inserted, structured and settled. */
function inserted(
  p: Project,
  snapshot: CopySnapshot,
  copies: Copies,
  beside: Marking | null,
  receive: Receive,
  rule: KeepRule,
  options: PasteOptions,
): Project {
  const layered = withLayers(p, snapshot);
  const provisional = {
    ...layered,
    markings: [...layered.markings, ...copies.blocks.flatMap((b) => b.markings)],
    annotations: [...layered.annotations, ...copies.annotations],
  };
  const joining = joiningOf(
    p,
    copies,
    beside,
    receive,
    rule,
    options,
    materializedIds(provisional),
  );
  let next: Project = {
    ...provisional,
    markings: arranged(layered, copies, joining),
  };
  for (const b of copies.blocks) {
    next = structuredRoot(next, b.rootId, joining.get(b.rootId) ?? null, options);
  }
  return settleFrom(p, next, options);
}

/**
 * Pastes the copy: new markings with new ids, with everything the originals have (names, locks, `needsReview`,
 * layers, types and values), `source` cleared and an anchor kept only inside the copy. `files` maps each original
 * container file to its copy's new name (container copies come with the canvas kind). Only the `one-space` kind is
 * pasted for now; the others fail with `invalid-arguments`. One project change.
 */
export function pasteItems(
  p: Project,
  snapshot: CopySnapshot,
  target: PasteTarget,
  ids: CopyIds,
  files: ReadonlyMap<string, string>,
  options: PasteOptions = {},
): PasteResult {
  void files;
  if (snapshot.kind !== 'one-space')
    fail('invalid-arguments', `a ${snapshot.kind} copy is not pasted yet`);
  return landed(p, snapshot, target, ids, 'materialized', options);
}

/** The paste of a duplicate: the target is the original, and the copy keeps its stored parent and slot, whatever its nature. */
export function duplicateBeside(
  p: Project,
  snapshot: CopySnapshot,
  markingId: string,
  ids: CopyIds,
  options: PasteOptions = {},
): PasteResult {
  return landed(p, snapshot, { kind: 'marking', markingId }, ids, 'any', options);
}

function landed(
  p: Project,
  snapshot: CopySnapshot,
  target: PasteTarget,
  ids: CopyIds,
  rule: KeepRule,
  options: PasteOptions,
): PasteResult {
  const { landing, beside } = landingOf(p, target);
  const converted = convertedMarkings(p, snapshot, landing, options);
  const box = boundingBox(converted.map((m) => m.rect)) as Rect;
  // A duplicate sits beside its original, whatever the original holds (decision 4 is about a paste).
  const receive = rule === 'any' ? BESIDE : receiving(p, snapshot, beside, box, options);
  const placed = placedMarkings(p, target, beside, receive, landing, converted);
  const copies = copiesOf(placed, snapshot, ids);
  return {
    project: inserted(p, snapshot, copies, beside, receive, rule, options),
    roots: copies.blocks.map((b) => ({ kind: 'm', id: b.rootId })),
  };
}
