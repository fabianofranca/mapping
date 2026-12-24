import { scaleRect } from './containers';
import { isMirror, unmirrored, withSettings } from './mirrorInvariants';
import type { CopyIds, CopyOptions } from './clipboard';
import { mayLieOutside } from './edgeRule';
import {
  boundingBox,
  clamp,
  containsRect,
  fromCanvasPoint,
  imageCanvasRect,
  imagePixelRect,
  right,
  bottom,
  translateRect,
  snapPlacement,
} from './geometry';
import { copiedContainer } from './containerCopy';
import {
  crossProjectNeeds,
  failNeed,
  mappedLayers,
  mappedStyles,
  pairKey,
  remappedValues,
  type CopyMaps,
} from './crossProjectPaste';
import { slotForPlacement, type PlacementSlot } from './components/slots';
import { creationParents } from './creationRule';
import { fail } from './errors';
import { markingCanvasRectOf, relocatedMarkings, settleFrom } from './hierarchySettle';
import { addLayer } from './layers';
import { materializedIds } from './nature';
import { projectIndex } from './projectIndex';
import { valuesDetached } from './styleResolve';
import { withoutSlot } from './settleStructure';
import {
  copySet,
  copySnapshot,
  duplicateSnapshot,
  spaceKey,
  type CopyRef,
  type CopySnapshot,
  type CopySpace,
} from './copySnapshot';
import {
  centeredOn,
  clearOfContainers,
  fits,
  placeBeside,
  placeInContainer,
  placeInFrame,
  placeInParent,
  placeInSlot,
  placeOnCanvas,
  placeRightOf,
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
  Style,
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
  /**
   * The copy came from another project (stage #3869, decisions 5 to 8 and 10): the paste refuses what the target lacks
   * (`crossProjectNeeds`), maps the layers, styles and references to the target's, and never detaches a style.
   */
  readonly foreign?: boolean;
}

export interface PasteResult {
  readonly project: Project;
  /** The pasted roots, in the order of the copy: they become the selection. */
  readonly roots: readonly CopyRef[];
}

/**
 * Which stored parents a copy placed beside a marking may take from it: `materialized` (a paste: the sibling rule, and
 * the target decides what receives it), `any` (a duplicate of one marking or of siblings: the original's parent and
 * slot, of any nature) or `none` (a duplicate of a group that is not of one parent: no stored parent, the creation
 * rule gives it). A duplicate (`any`, `none`) always lands beside, whatever the target holds.
 */
export type KeepRule = 'materialized' | 'any' | 'none';

/** The copies, ready to insert: the markings grouped by root, with new ids. */
interface Copies {
  readonly blocks: readonly { readonly rootId: string; readonly markings: Marking[] }[];
  readonly annotations: readonly Annotation[];
  /** The containers a canvas or mixed copy makes (decision 10). */
  readonly containers: readonly ProjectContainer[];
  /** The copied markings of those containers: they belong to no root's block. */
  readonly extra: readonly Marking[];
  /** The old-to-new ids of the annotations, entries and rows (decision 10): the references of a foreign paste follow them. */
  readonly maps: CopyMaps;
}

/** The entry and row maps `copiedAnnotation` fills while it makes the new ids (keys: `pairKey(annotation, old id)`). */
interface IdRecord {
  readonly entries: Map<string, string>;
  readonly rows: Map<string, string>;
}

/** The table rows of typed values, nested rows included, get new ids (references to the originals stay as they are). */
function withNewRowIds(
  values: TypedValues | null,
  ids: CopyIds,
  onRow: (oldId: string, newId: string) => void,
): TypedValues | null {
  if (values === null) return null;
  const renewed = (old: JsonValue): string => {
    const id = ids.newId();
    onRow(String(old), id);
    return id;
  };
  const fresh = (v: JsonValue): JsonValue => {
    // An `object` field holds tables too: its values are searched for rows.
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v).map(([k, inner]) => [k, fresh(inner)]));
    }
    if (
      !Array.isArray(v) ||
      !v.every((r) => typeof r === 'object' && r !== null && '_id' in r)
    ) {
      return v;
    }
    return v.map((row) => {
      const cells = Object.entries(row as { readonly [k: string]: JsonValue }).map(
        ([column, cell]) =>
          [column, column === '_id' ? renewed(cell) : fresh(cell)] as const,
      );
      return Object.fromEntries(cells);
    });
  };
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fresh(v)]));
}

/** The free layers the copy used that no longer exist are recreated (decision 1); a missing specialization type refuses. */
function withLayers(p: Project, snapshot: CopySnapshot): Project {
  let next = p;
  for (const a of snapshot.annotations) {
    if (a.type !== null && findSpecType(p, a.type) === null) fail('spec-missing', a.id);
  }
  const live = new Set(p.layers.map((l) => l.id));
  for (const layer of snapshot.layers) {
    if (live.has(layer.id)) continue;
    if (layer.spec !== null) fail('spec-missing', layer.id);
    next = addLayer(next, {
      id: layer.id,
      name: layer.name,
      color: layer.color,
      ...(layer.icon === undefined ? {} : { icon: layer.icon }),
    });
    live.add(layer.id);
  }
  return next;
}

/** The copy of an annotation, with the new ids of its marking, owner, entries and rows. */
function copiedAnnotation(
  a: Annotation,
  marking: ReadonlyMap<string, string>,
  annotation: ReadonlyMap<string, string>,
  ids: CopyIds,
  record: IdRecord,
): Annotation {
  return {
    ...a,
    id: annotation.get(a.id) as string,
    markingId: marking.get(a.markingId) as string,
    parentAnnotationId: annotation.get(a.parentAnnotationId ?? '') ?? null,
    entries: a.entries.map((e) => {
      const id = ids.newId();
      record.entries.set(pairKey(a.id, e.id), id);
      return { ...e, id };
    }),
    values: withNewRowIds(a.values, ids, (old, id) =>
      record.rows.set(pairKey(a.id, old), id),
    ),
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

/**
 * The copies of the converted markings and of the annotations, with new ids: `placed` holds every copied marking in
 * the place it lands (the root markings' blocks, and the markings of the carried containers as `extra`).
 */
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
  const inBlock = new Set<string>();
  const blocks = snapshot.roots
    .filter((r) => r.kind === 'm')
    .map((r) => {
      const list = members.get(r.id) ?? [];
      for (const m of list) inBlock.add(m.id);
      return {
        rootId: marking.get(r.id) as string,
        markings: list.map((m) =>
          copiedMarking(byId.get(m.id) as Marking, rootIds, marking),
        ),
      };
    });
  const extra = placed
    .filter((m) => !inBlock.has(m.id))
    .map((m) => copiedMarking(m, rootIds, marking));
  const record: IdRecord = { entries: new Map(), rows: new Map() };
  const annotations = snapshot.annotations.map((a) =>
    copiedAnnotation(a, marking, annotation, ids, record),
  );
  return {
    blocks,
    extra,
    containers: [],
    annotations,
    maps: { annotations: annotation, ...record },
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
  const drawnType = new Map<string, string>();
  for (const a of snapshot.annotations) {
    if (drawnType.has(a.markingId) || a.type === null || a.values === null) continue;
    if (findSpecType(own, a.type)?.type.component !== undefined) {
      drawnType.set(a.markingId, a.type.typeId);
    }
  }
  const types: string[] = [];
  for (const root of snapshot.roots) {
    const typeId = materialized.has(root.id) ? drawnType.get(root.id) : undefined;
    if (typeId === undefined) return null;
    types.push(typeId);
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

/**
 * Does a copy box have room inside `area`: it fits and is smaller in both sizes? A copy as big as the target (the
 * usual copy and paste with the original still selected) has one spot, on top of the original, where the geometry
 * would give the original's children to the copy.
 */
const hasRoomIn = (box: Rect, area: Rect): boolean =>
  fits(box, area) && box.width < area.width && box.height < area.height;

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
  return containsOthers(p, target) && hasRoomIn(box, target.rect)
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
    if (
      container &&
      !containsRect(imagePixelRect(container), rect) &&
      !(beside !== null && mayLieOutside(p, beside) && !m.floating && !m.decorative)
    )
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
  if (rule !== 'materialized') return rule === 'any';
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
  const after = new Map<string, Marking[]>();
  for (const b of copies.blocks) {
    const home = joining.get(b.rootId);
    if (home) after.set(home.after, [...(after.get(home.after) ?? []), ...b.markings]);
  }
  const list: Marking[] = [];
  for (const m of p.markings) {
    list.push(m, ...(after.get(m.id) ?? []));
    after.delete(m.id);
  }
  // A group whose marking is gone goes at the end, in its order.
  for (const group of after.values()) list.push(...group);
  const rest = copies.blocks.filter((b) => !joining.has(b.rootId));
  return [...list, ...rest.flatMap((b) => b.markings), ...copies.extra];
}

/**
 * The pasted annotation keeps its style when the target project has a style of that id and of the annotation's type.
 * Otherwise it leaves the style and writes the style's linked values (as the snapshot kept them) into its own fields,
 * so the look does not change and no link points at a missing style.
 */
function withLiveStyle(
  p: Project,
  snapshot: CopySnapshot,
  a: Annotation,
  ids: CopyIds,
): Annotation {
  if (a.style === undefined) return a;
  const live = projectIndex(p).styles.get(a.style);
  const type = a.type;
  if (
    live !== undefined &&
    type !== null &&
    live.type.specId === type.specId &&
    live.type.typeId === type.typeId
  ) {
    return a;
  }
  const { style: styleId, ...left } = a;
  const source = snapshot.styles.find((s) => s.id === styleId);
  // The style's custom columns stay with the annotation (decision 16), as `detachStyle` does.
  const rest = withStyleColumns(left, source);
  const found = type === null ? null : findSpecType(p, type);
  if (source === undefined || found === null || rest.values === null) return rest;
  return { ...rest, values: valuesDetached(rest.values, found.type, source, ids.newId) };
}

/** The annotation with the style's column lists of the fields it has no list of its own for. */
function withStyleColumns(a: Annotation, style: Style | undefined): Annotation {
  if (style?.columns === undefined) return a;
  const columns = { ...style.columns, ...a.columns };
  return Object.keys(columns).length === 0 ? a : { ...a, columns };
}

/** The target with the copy's free layers recreated, and the annotations of a paste inside the project they came from. */
function sameProjectAnnotations(
  p: Project,
  snapshot: CopySnapshot,
  copies: Copies,
  ids: CopyIds,
): { project: Project; annotations: Annotation[] } {
  const project = withLayers(p, snapshot);
  return {
    project,
    annotations: copies.annotations.map((a) => withLiveStyle(project, snapshot, a, ids)),
  };
}

/**
 * The annotations of a paste from another project (decisions 6 to 8): each in the target's layer and linked to the
 * target's style, with its references pointing to the copy, or kept, or cleared. The target's free layers the copy
 * needs are created. `crossProjectNeeds` already said the target has the rest.
 */
function foreignAnnotations(
  p: Project,
  snapshot: CopySnapshot,
  copies: Copies,
  ids: CopyIds,
): { project: Project; annotations: Annotation[] } {
  const { project, map } = mappedLayers(p, snapshot, ids.newId);
  const styles = mappedStyles(project, snapshot);
  const annotations = copies.annotations.map((a): Annotation => {
    const { style, ...rest } = a;
    const linked = style === undefined ? undefined : styles.get(style);
    const type = a.type === null ? null : (findSpecType(project, a.type)?.type ?? null);
    return {
      ...rest,
      layerId: map.get(a.layerId) ?? a.layerId,
      values:
        a.values === null ? null : remappedValues(project, type, a.values, copies.maps),
      ...(linked === undefined ? {} : { style: linked }),
    };
  });
  return { project, annotations };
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
  ids: CopyIds,
): Project {
  const { project: layered, annotations } = options.foreign
    ? foreignAnnotations(p, snapshot, copies, ids)
    : sameProjectAnnotations(p, snapshot, copies, ids);
  const provisional = {
    ...layered,
    containers: [...layered.containers, ...copies.containers],
    markings: [
      ...layered.markings,
      ...copies.blocks.flatMap((b) => b.markings),
      ...copies.extra,
    ],
    annotations: [...layered.annotations, ...annotations],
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
 * container file to its copy's new name (the model never reads a file). A `one-space` copy lands by decisions 6 and 7;
 * a `canvas` or `mixed` one, which carries containers or notes, by decisions 8 to 10. One project change.
 */
export function pasteItems(
  p: Project,
  snapshot: CopySnapshot,
  target: PasteTarget,
  ids: CopyIds,
  files: ReadonlyMap<string, string>,
  options: PasteOptions = {},
): PasteResult {
  if (options.foreign) {
    const need = crossProjectNeeds(p, snapshot);
    if (need !== null) failNeed(need);
  }
  if (snapshot.kind !== 'one-space') {
    const where = groupWhere(p, snapshot, target);
    return pastedGroup(p, snapshot, where, ids, files, options);
  }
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

/** `besideAs` stands for the target marking as the one the copy goes beside (a duplicated group's box). */
function landed(
  p: Project,
  snapshot: CopySnapshot,
  target: PasteTarget,
  ids: CopyIds,
  rule: KeepRule,
  options: PasteOptions,
  besideAs?: Marking,
): PasteResult {
  const { landing, beside: found } = landingOf(p, target);
  const beside = besideAs ?? found;
  const converted = convertedMarkings(p, snapshot, landing, options);
  const box = boundingBox(converted.map((m) => m.rect)) as Rect;
  // A duplicate sits beside its original, whatever the original holds (decision 4 is about a paste).
  const receive =
    rule === 'materialized' ? receiving(p, snapshot, beside, box, options) : BESIDE;
  const placed = placedMarkings(p, target, beside, receive, landing, converted);
  const copies = copiesOf(placed, snapshot, ids);
  return {
    project: inserted(p, snapshot, copies, beside, receive, rule, options, ids),
    roots: copies.blocks.map((b) => ({ kind: 'm', id: b.rootId })),
  };
}

// ---------------------------------------------------------------------------------------
// Canvas and mixed copies (decisions 8, 9 and 10)

/** Where a canvas or mixed copy lands: the page, and the corner of its box B (the roots' canvas footprints). */
interface GroupWhere {
  readonly pageId: string;
  readonly corner: (box: Rect) => PastePoint;
}

const centerOf = (r: Rect): PastePoint => ({
  x: r.x + r.width / 2,
  y: r.y + r.height / 2,
});

/** What a paste target says about a canvas or mixed copy: its page, the container it is in and the point. */
interface TargetFacts {
  readonly pageId: string;
  readonly container: ProjectContainer | null;
  readonly marking: Marking | null;
  readonly point: PastePoint | null;
}

function targetFacts(p: Project, target: PasteTarget): TargetFacts {
  const index = projectIndex(p);
  if (target.kind === 'canvas') {
    requirePage(p, target.pageId);
    return { pageId: target.pageId, container: null, marking: null, point: target.point };
  }
  if (target.kind === 'container') {
    const container =
      index.containers.get(target.containerId) ?? fail('not-found', target.containerId);
    return { pageId: container.pageId, container, marking: null, point: target.point };
  }
  const marking =
    index.markings.get(target.markingId) ?? fail('not-found', target.markingId);
  const container = containerOfMarking(p, marking);
  return {
    pageId: pageOfMarking(marking, container),
    container,
    marking,
    point: target.point ?? null,
  };
}

const containerOfMarking = (p: Project, m: Marking): ProjectContainer | null =>
  m.containerId === null ? null : (projectIndex(p).containers.get(m.containerId) ?? null);

const pageOfMarking = (m: Marking, container: ProjectContainer | null): string =>
  container?.pageId ?? m.pageId ?? fail('not-found', m.id);

/** Is the marking an observation canvas marking that contains others and in which a box of `box`'s size fits (decision 8)? */
function receivesCanvasCopy(p: Project, marking: Marking | null, box: Rect): boolean {
  return (
    marking !== null &&
    marking.containerId === null &&
    !marking.floating &&
    !marking.decorative &&
    !materializedIds(p).has(marking.id) &&
    containsOthers(p, marking) &&
    hasRoomIn(box, marking.rect)
  );
}

/** The corner of a canvas copy's box B for the target (decision 8). */
function canvasCorner(p: Project, facts: TargetFacts, box: Rect): PastePoint {
  const { container, marking, point } = facts;
  if (container !== null)
    return placeRightOf(imageCanvasRect(container, container.placement));
  if (marking !== null && receivesCanvasCopy(p, marking, box)) {
    const inside = placeInFrame(box, point, marking.rect, insideObstacles(p, marking));
    if (inside !== null) return inside;
  }
  return centeredOn(box, point ?? centerOf(marking?.rect ?? box));
}

/** The corner of a mixed copy's box B: centered on the point; the target counts only for the page (decision 9). */
function mixedCorner(p: Project, facts: TargetFacts, box: Rect): PastePoint {
  const { container, marking, point } = facts;
  const own = marking ? markingCanvasRectOf(p, marking) : null;
  const fallback = container ? imageCanvasRect(container, container.placement) : own;
  return centeredOn(box, point ?? centerOf(fallback ?? box));
}

function groupWhere(p: Project, snapshot: CopySnapshot, target: PasteTarget): GroupWhere {
  const facts = targetFacts(p, target);
  return {
    pageId: facts.pageId,
    corner: (box) =>
      snapshot.kind === 'canvas'
        ? canvasCorner(p, facts, box)
        : mixedCorner(p, facts, box),
  };
}

/** The project the group reads: the containers as the copy saw them (and the live others), the copied markings. */
function snapshotProject(p: Project, snapshot: CopySnapshot): Project {
  const records = new Map(p.containers.map((c) => [c.id, c] as const));
  for (const s of snapshot.spaces)
    if (s.container) records.set(s.container.id, s.container);
  for (const c of snapshot.containers) records.set(c.id, c);
  return { ...p, containers: [...records.values()], markings: snapshot.markings };
}

/** The canvas footprint of a root: a container's rectangle on the canvas, a marking's rectangle in canvas units. */
function footprintOf(src: Project, root: CopyRef): Rect {
  const index = projectIndex(src);
  if (root.kind === 'i') {
    const c = index.containers.get(root.id) ?? fail('not-found', root.id);
    return imageCanvasRect(c, c.placement);
  }
  return markingCanvasRectOf(
    src,
    index.markings.get(root.id) ?? fail('not-found', root.id),
  );
}

/** The box of what must stay off the page's containers: the carried containers and the non-floating canvas markings. */
function clearanceBox(snapshot: CopySnapshot): Rect | null {
  const containers = snapshot.containers.map((c) => imageCanvasRect(c, c.placement));
  const markings = snapshot.markings
    .filter((m) => m.containerId === null && !m.floating)
    .map((m) => m.rect);
  return boundingBox([...containers, ...markings]);
}

/** The shift of the whole block, in canvas units: to the corner, then off the page's containers (decision 8). */
function blockShift(
  p: Project,
  snapshot: CopySnapshot,
  pageId: string,
  box: Rect,
  corner: PastePoint,
): PastePoint {
  const dx = Math.round(corner.x - box.x);
  const dy = Math.round(corner.y - box.y);
  const clearance = clearanceBox(snapshot);
  const screens = containersOfPage(p, pageId).map((c) => imageCanvasRect(c, c.placement));
  const move = clearOfContainers(
    clearance === null ? null : translateRect(clearance, dx, dy),
    screens,
  );
  return { x: dx + move.x, y: dy + move.y };
}

/** The container (a pasted one first, then one of the page) whose canvas rectangle holds the point. */
function containerAt(
  p: Project,
  pasted: readonly ProjectContainer[],
  pageId: string,
  point: PastePoint,
): ProjectContainer | null {
  const holds = (c: ProjectContainer): boolean => {
    const r = imageCanvasRect(c, c.placement);
    return (
      point.x >= r.x && point.x <= right(r) && point.y >= r.y && point.y <= bottom(r)
    );
  };
  return pasted.find(holds) ?? containersOfPage(p, pageId).find(holds) ?? null;
}

/** The markings, moved on the canvas as little as it takes for their box to lie inside `area`. */
function insideArea(markings: readonly Marking[], area: Rect): Marking[] {
  const box = boundingBox(markings.map((m) => m.rect)) as Rect;
  const dx = clamp(0, area.x - box.x, right(area) - right(box));
  const dy = clamp(0, area.y - box.y, bottom(area) - bottom(box));
  return markings.map((m) => ({ ...m, rect: translateRect(m.rect, dx, dy) }));
}

/** What a group needs to place a root that lived in a container. */
interface RootContext {
  readonly src: Project;
  readonly pageId: string;
  readonly shift: PastePoint;
  readonly pasted: readonly ProjectContainer[];
  readonly members: ReadonlyMap<string, Marking[]>;
  readonly options: PasteOptions;
}

/**
 * A root that lived in a container (mixed copy, decision 9): it lands in the container under the center of its
 * footprint after the shift (a pasted one or one of the page), converted as the settle converts, else on the canvas.
 */
function landedRoot(p: Project, root: CopyRef, cx: RootContext): Marking[] {
  const ids = new Set((cx.members.get(root.id) ?? []).map((m) => m.id));
  const canvas = { containerId: null, pageId: cx.pageId };
  const onCanvas = relocatedMarkings(cx.src, ids, canvas, cx.options).map((m) => ({
    ...m,
    rect: translateRect(m.rect, cx.shift.x, cx.shift.y),
  }));
  const foot = footprintOf(cx.src, root);
  const center = centerOf(translateRect(foot, cx.shift.x, cx.shift.y));
  const host = containerAt(p, cx.pasted, cx.pageId, center);
  const area = host === null ? null : imageCanvasRect(host, host.placement);
  const box = boundingBox(onCanvas.map((m) => m.rect)) as Rect;
  if (host === null || area === null || !fits(box, area)) return onCanvas;
  const base = {
    ...p,
    containers: [...p.containers, ...cx.pasted],
    markings: insideArea(onCanvas, area),
  };
  return relocatedMarkings(base, ids, { containerId: host.id, pageId: null }, cx.options);
}

/** Every copied marking in the place it lands: canvas ones shifted, a carried container's in its copy, the others by root. */
function placedGroup(
  p: Project,
  snapshot: CopySnapshot,
  cx: RootContext,
  newContainers: ReadonlyMap<string, string>,
): Marking[] {
  const moved = new Map<string, Marking>();
  const byId = new Map(snapshot.markings.map((m) => [m.id, m] as const));
  for (const root of snapshot.roots) {
    if (root.kind === 'i') continue;
    const m = byId.get(root.id) as Marking;
    if (m.containerId === null) continue;
    for (const placed of landedRoot(p, root, cx)) moved.set(placed.id, placed);
  }
  return snapshot.markings.map((m) => {
    const known = moved.get(m.id);
    if (known) return known;
    if (m.containerId === null) {
      return {
        ...m,
        rect: translateRect(m.rect, cx.shift.x, cx.shift.y),
        pageId: cx.pageId,
      };
    }
    return { ...m, containerId: newContainers.get(m.containerId) ?? m.containerId };
  });
}

/** The pasted roots, in the order of the copy: a container's copy is `i`, a marking's `m`. */
function pastedRoots(
  snapshot: CopySnapshot,
  copies: Copies,
  newContainers: ReadonlyMap<string, string>,
): CopyRef[] {
  const markings = copies.blocks.map((b) => b.rootId);
  let next = 0;
  return snapshot.roots.map((r) =>
    r.kind === 'i'
      ? { kind: 'i', id: newContainers.get(r.id) as string }
      : { kind: 'm', id: markings[next++] as string },
  );
}

/** The copy with the original's size and settings, keeping its displayed width on the canvas. */
function followedCopy(
  copy: ProjectContainer,
  original: ProjectContainer,
): ProjectContainer {
  const scale = (copy.placement.scale * copy.width) / original.width;
  const followed = withSettings(copy, original);
  return { ...followed, placement: snapPlacement({ ...copy.placement, scale }) };
}

/** The copied mirror as its original in the target is now; anything else as it was copied. */
function asFollowed(p: Project, c: ProjectContainer): ProjectContainer {
  if (!isMirror(c)) return c;
  const original = projectIndex(p).containers.get(c.mirrorOf as string);
  return original && !isMirror(original) ? followedCopy(c, original) : c;
}

/**
 * The link of a pasted mirror (decision 15): to the original in the target (`asFollowed` sized it); else to the copy of
 * the original that comes in the same paste; else it becomes a plain container without a file.
 */
function relinkedMirror(
  p: Project,
  copy: ProjectContainer,
  newContainers: ReadonlyMap<string, string>,
): ProjectContainer {
  if (!isMirror(copy)) return copy;
  const originalId = copy.mirrorOf as string;
  const original = projectIndex(p).containers.get(originalId);
  if (original && !isMirror(original)) return copy;
  const pasted = newContainers.get(originalId);
  return pasted === undefined ? unmirrored(copy) : { ...copy, mirrorOf: pasted };
}

/** The markings of a mirror whose original changed size since the copy, rescaled to the size it has now. */
function inMirrorUnits(
  markings: Marking[],
  snapshot: CopySnapshot,
  pasted: readonly ProjectContainer[],
  newContainers: ReadonlyMap<string, string>,
): Marking[] {
  const after = new Map(pasted.filter(isMirror).map((c) => [c.id, c] as const));
  // Only what was copied inside the mirror is in its old pixels; what lands in it now is already converted.
  const held = new Map(snapshot.markings.map((m) => [m.id, m.containerId] as const));
  const resized = new Map(
    snapshot.containers.flatMap((before) => {
      const id = newContainers.get(before.id) as string;
      const now = after.get(id);
      const same = !now || (now.width === before.width && now.height === before.height);
      return same ? [] : [[before.id, { before, now }] as const];
    }),
  );
  if (resized.size === 0) return markings;
  return markings.map((m) => {
    const size = resized.get(held.get(m.id) ?? '');
    return size ? { ...m, rect: scaleRect(m.rect, size.before, size.now) } : m;
  });
}

/** Pastes a canvas or mixed copy where `where` says (decisions 8 to 10): containers with their files, the shift and the roots. */
function pastedGroup(
  p: Project,
  snapshot: CopySnapshot,
  where: GroupWhere,
  ids: CopyIds,
  files: ReadonlyMap<string, string>,
  options: PasteOptions,
): PasteResult {
  // The mirrors take their original's size before the block is cleared off the page's containers.
  const sized = {
    ...snapshot,
    containers: snapshot.containers.map((c) => asFollowed(p, c)),
  };
  const src = snapshotProject(p, sized);
  const box = boundingBox(snapshot.roots.map((r) => footprintOf(src, r))) as Rect;
  const shift = blockShift(p, sized, where.pageId, box, where.corner(box));
  const newContainers = new Map(
    snapshot.containers.map((c) => [c.id, ids.newId()] as const),
  );
  const pasted = sized.containers.map((c) =>
    relinkedMirror(
      p,
      copiedContainer(c, {
        id: newContainers.get(c.id) as string,
        pageId: where.pageId,
        files,
        dx: shift.x,
        dy: shift.y,
      }),
      newContainers,
    ),
  );
  const cx: RootContext = {
    src,
    pageId: where.pageId,
    shift,
    pasted,
    members: blocksOf(snapshot),
    options,
  };
  const placed = inMirrorUnits(
    placedGroup(p, snapshot, cx, newContainers),
    snapshot,
    pasted,
    newContainers,
  );
  const copies = { ...copiesOf(placed, snapshot, ids), containers: pasted };
  return {
    project: inserted(p, snapshot, copies, null, BESIDE, 'materialized', options, ids),
    roots: pastedRoots(snapshot, copies, newContainers),
  };
}

// ---------------------------------------------------------------------------------------
// Duplicate (decision 12)

/** The roots grouped by the space they live in: a container's markings, or the canvas of a page (containers too). */
function rootGroups(p: Project, roots: readonly CopyRef[]): CopyRef[][] {
  const index = projectIndex(p);
  const groups = new Map<string, CopyRef[]>();
  for (const r of roots) {
    const key =
      r.kind === 'i'
        ? spaceKey({
            containerId: null,
            pageId: (index.containers.get(r.id) as ProjectContainer).pageId,
          })
        : spaceKey(index.markings.get(r.id) as Marking);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()];
}

/** A group of markings of one container, duplicated beside its own box; siblings of one stored parent stay in it. */
function duplicatedBeside(
  p: Project,
  group: readonly CopyRef[],
  ids: CopyIds,
  options: PasteOptions,
): PasteResult {
  const index = projectIndex(p);
  const markings = group.map((r) => index.markings.get(r.id) as Marking);
  const last = markings[markings.length - 1] as Marking;
  const box = boundingBox(markings.map((m) => m.rect)) as Rect;
  const nature = materializedIds(p);
  const siblings = markings.every(
    (m) => nature.has(m.id) && m.parentId === last.parentId && m.slot === last.slot,
  );
  const target: PasteTarget = { kind: 'marking', markingId: last.id };
  return landed(
    p,
    copySnapshot(p, group),
    target,
    ids,
    siblings ? 'any' : 'none',
    options,
    { ...last, rect: box },
  );
}

/** One group, duplicated in its own space: a single marking by `duplicateMarking`'s rule, a container group by its box. */
function duplicatedGroup(
  p: Project,
  group: readonly CopyRef[],
  ids: CopyIds,
  files: ReadonlyMap<string, string>,
  options: PasteOptions,
): PasteResult {
  const index = projectIndex(p);
  const first = group[0] as CopyRef;
  if (group.length === 1 && first.kind === 'm') {
    return duplicateBeside(p, duplicateSnapshot(p, first.id), first.id, ids, options);
  }
  const inContainer =
    first.kind === 'm' && (index.markings.get(first.id) as Marking).containerId !== null;
  if (inContainer) return duplicatedBeside(p, group, ids, options);
  const snapshot = copySnapshot(p, group);
  const page =
    first.kind === 'i'
      ? (index.containers.get(first.id) as ProjectContainer).pageId
      : ((index.markings.get(first.id) as Marking).pageId as string);
  return pastedGroup(
    p,
    snapshot,
    { pageId: page, corner: (box) => placeRightOf(box) },
    ids,
    files,
    options,
  );
}

/**
 * Duplicates the selection (stage #3249, decision 12): the roots grouped by space, each group copied beside itself in
 * its own space. A single marking (and a group of materialized siblings) keeps its stored parent and slot right after
 * the original; a group of markings goes beside its own box (decision 6); a canvas-level group, containers and notes
 * included, to the right of its own box at `IMAGE_GAP`, then off the page's containers (decision 8). `files` maps
 * each original container file to its copy's new name. One project change; the copies are the new roots.
 */
export function duplicateItems(
  p: Project,
  refs: readonly CopyRef[],
  ids: CopyIds,
  files: ReadonlyMap<string, string>,
  options: PasteOptions = {},
): PasteResult {
  let project = p;
  const roots: CopyRef[] = [];
  for (const group of rootGroups(p, copySet(p, refs).roots)) {
    const done = duplicatedGroup(project, group, ids, files, options);
    project = done.project;
    roots.push(...done.roots);
  }
  return { project, roots };
}
