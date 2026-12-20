import { releaseStrandedAnchors } from './anchorRelease';
import {
  EPSILON,
  IDENTITY_PLACEMENT,
  containsRect,
  containsRectApprox,
  fromCanvasRect,
  imageCanvasRect,
  imagePixelRect,
  toCanvasRect,
  type Size,
} from './geometry';
import { reconcilePerspectives, reconcilePerspectivesFrom } from './perspectiveReconcile';
import { mayLieOutside } from './edgeRule';
import { materializedIds } from './nature';
import { markingsById, projectIndex } from './projectIndex';
import { settleDelta, type SettleDelta } from './settleDelta';
import { localParents, type Dirty } from './settleLocal';
import { canContain, equalRectRanks, pickParent, type Entry } from './settleParent';
import {
  advancePositions,
  knownPositions,
  rememberPositions,
  scanSpaceEntry,
  type PositionTable,
  type SpaceEntry,
} from './settlePositions';
import {
  boundingOrigin,
  isScaled,
  minInTarget,
  scaleAround,
  spaceDensity,
  unitsFactor,
  type SpaceUnits,
} from './settleUnits';
import {
  anchorOf,
  needsReparent,
  reparented,
  withoutSlot,
  type Structure,
} from './settleStructure';
import { derivedStructure } from './settleStructureDerive';
import { buildRectIndex, type RectIndex } from './spaceIndex';
import type { Marking, Placement, Project, ProjectContainer, Rect } from './types';

// Containment by geometry (rules in docs/ARCHITECTURE.md, "Spaces, containment and gestures" and
// in docs/FORMAT.md, "Fields of v13 (containment)"). Who contains whom is decided by the tool and
// written to the JSON: the agent reads `parentId` (of the marking and of the container) and
// never computes intersections. "Inside" always means fully contained; the tolerance lives in
// the interaction (`src/canvas/`), never here.

/**
 * Options of the operations that touch geometry. `settle: false` only in gesture previews
 * (containment frozen while the pointer moves); every other call settles. `minSizeOf` gives the
 * minimum size of the component that draws the marking (the model knows no components): it applies
 * when converting the `rect` to another space.
 *
 * Contract of `minSizeOf` (stage #2210): it returns `null` **only** for a marking that draws no
 * component, and the size it returns is in pixels of the marking's current space. That is how the
 * settle knows who draws a component: a set of markings that changes space with another
 * `density × scale` and holds one of them keeps its size in component units (`settleUnits.ts`),
 * and the minimum of each member that has one is multiplied by the target density over the source
 * one. Without `minSizeOf` no marking counts as a component, and the conversion keeps the size
 * the person sees on screen.
 *
 * `before` is the project from before the operation: the perspectives and the arrival marks are
 * reconciled by comparing the two (`reconcilePerspectives`); without it, the project that enters
 * the settle applies.
 */
export interface SettleOptions {
  readonly settle?: boolean;
  readonly minSizeOf?: (markingId: string) => Size | null;
  readonly before?: Project;
}

/** Coordinate space of a marking: its container or the canvas. */
export interface Space {
  /** `null` = the canvas. */
  readonly containerId: string | null;
  /** The container's, or the identity on the canvas. */
  readonly placement: Placement;
  /** Container rectangle in its own pixels; `null` on the canvas (no limit). */
  readonly bounds: Rect | null;
}

export const CANVAS_SPACE: Space = {
  containerId: null,
  placement: IDENTITY_PLACEMENT,
  bounds: null,
};

/** Space of the container. */
export function containerSpace(container: ProjectContainer): Space {
  return {
    containerId: container.id,
    placement: container.placement,
    bounds: imagePixelRect(container),
  };
}

/**
 * Space of the marking. A marking of a nonexistent container (invalid project) falls on the
 * canvas, so that whoever draws does not break; the repair is what resolves it.
 */
export function spaceOf(p: Project, marking: Pick<Marking, 'containerId'>): Space {
  if (marking.containerId === null) return CANVAS_SPACE;
  const container = projectIndex(p).containers.get(marking.containerId);
  return container ? containerSpace(container) : CANVAS_SPACE;
}

/** Rectangle of the marking in canvas units (decimal on a container marking). */
export function markingCanvasRectOf(p: Project, marking: Marking): Rect {
  return toCanvasRect(spaceOf(p, marking).placement, marking.rect);
}

/**
 * The container that fully contains the `canvas` rectangle (canvas units). Since containers do
 * not overlap, there is at most one; `null` = none (the space is the canvas). Each page is a
 * canvas of its own: with `pageId`, only the containers of that page count.
 */
export function containerContaining(
  p: Project,
  canvas: Rect,
  pageId?: string | null,
): ProjectContainer | null {
  for (const c of p.containers) {
    if (pageId !== undefined && pageId !== null && c.pageId !== pageId) continue;
    if (containsRectApprox(imageCanvasRect(c, c.placement), canvas)) return c;
  }
  return null;
}

/**
 * The parent that the settle would choose among the `candidates` markings of space
 * `containerId` (all already valid by geometry: they contain what is to be put inside): of the
 * smallest area, the innermost of each chain of equal rectangles (`equalRectRanks`), and the
 * `current`, if it is one of them. Wrap uses this to find the set's current parent through the
 * chain, never through the array.
 */
export function enclosingAmong(
  p: Project,
  containerId: string | null,
  candidates: ReadonlySet<string>,
  current: string | null,
  pageId?: string | null,
): string | null {
  const group: Entry[] = [];
  const materialized = materializedIds(p);
  p.markings.forEach((m, i) => {
    // A materialized marking is never a parent by geometry (stored structure, #3087).
    if (m.floating || m.decorative || materialized.has(m.id)) return;
    if (m.containerId !== containerId) return;
    if (containerId === null && pageId !== undefined && m.pageId !== pageId) return;
    group.push({ m, i });
  });
  const ranks = new Map<string, number>();
  equalRectRanks(group, ranks);
  const inside = group.filter((e) => candidates.has(e.m.id));
  return pickParent(inside, current, (id) => ranks.get(id) ?? -1);
}

type ContainerLookup = (id: string) => ProjectContainer | undefined;

/**
 * Reconciles the perspectives only with what changed between `reference` and `settled`; when in
 * doubt, with everything.
 */
function reconcileSettled(
  reference: Project,
  settled: Project,
  known?: { readonly delta: SettleDelta | null },
): Project {
  const delta = known
    ? known.delta
    : reference === settled
      ? null
      : settleDelta(reference, settled);
  return delta
    ? reconcilePerspectivesFrom(reference, settled, delta)
    : reconcilePerspectives(reference, settled);
}

/**
 * Stores the per-space positions of the result, so that the next operation does not scan the
 * project: those the settle built, or the previous ones plus what the operation created
 * (`advancePositions`).
 */
function rememberTable(
  before: Project,
  settled: Project,
  delta: SettleDelta | null,
  table: TableHolder,
): void {
  if (delta === null || !delta.stable) return;
  const advanced =
    table.known &&
    !table.moved &&
    advancePositions(table.known, delta, before.markings, settled.markings);
  if (!advanced && table.built.size === 0) return;
  rememberPositions(settled.markings, new Map([...(advanced || []), ...table.built]));
}

/** Units of the canvas space: density 1 and scale 1. */
const CANVAS_UNITS: SpaceUnits = { density: 1, scale: 1 };

/** Density and scale of a container's space. */
function unitsOf(container: ProjectContainer): SpaceUnits {
  return { density: spaceDensity(container.density), scale: container.placement.scale };
}

/** One end of a space change: the space key (for the sets), its units and the space itself. */
interface Landing {
  readonly key: string;
  readonly units: SpaceUnits;
  readonly space: Space;
}

/** A marking that the geometry takes to another space (the first pass of `moveToSpaces`). */
interface Move {
  readonly index: number;
  readonly marking: Marking;
  /** The marking's footprint on the canvas before the change (canvas units, decimal). */
  readonly canvas: Rect;
  /** The page of the canvas the marking is on, or lands on when it leaves its container. */
  readonly pageId: string | null;
  readonly from: Landing;
  readonly to: Landing;
}

/** Where the marking is: its footprint on the canvas, its page and its space; `null` = it stays as it is. */
function sourceOf(
  m: Marking,
  containerOf: ContainerLookup,
): { canvas: Rect; pageId: string | null; from: Landing } | null {
  if (m.containerId === null) {
    return {
      canvas: m.rect,
      pageId: m.pageId,
      from: { key: canvasKey(m.pageId), units: CANVAS_UNITS, space: CANVAS_SPACE },
    };
  }
  const own = containerOf(m.containerId);
  // Nonexistent container: invalid project; the repair resolves it, the settle does not invent.
  if (!own) return null;
  if (!m.floating && containsRect(imagePixelRect(own), m.rect)) return null;
  return {
    canvas: toCanvasRect(own.placement, m.rect),
    pageId: own.pageId,
    from: { key: own.id, units: unitsOf(own), space: containerSpace(own) },
  };
}

/** The space the geometry gives a footprint: the container that fully contains it, otherwise the canvas. */
function targetOf(
  p: Project,
  m: Marking,
  canvas: Rect,
  pageId: string | null,
): Landing | null {
  const target = m.floating ? null : containerContaining(p, canvas, pageId);
  if (target !== null) {
    return { key: target.id, units: unitsOf(target), space: containerSpace(target) };
  }
  if (m.containerId === null) return null;
  return { key: canvasKey(pageId), units: CANVAS_UNITS, space: CANVAS_SPACE };
}

/** The change of space the geometry gives the marking; `null` if nothing changes. */
function moveOf(
  p: Project,
  m: Marking,
  index: number,
  containerOf: ContainerLookup,
): Move | null {
  // A laid-out child keeps its container and its stored parent past the container's edge (D1).
  if (mayLieOutside(p, m)) return null;
  const source = sourceOf(m, containerOf);
  if (source === null) return null;
  const to = targetOf(p, m, source.canvas, source.pageId);
  if (to === null) return null;
  return { index, marking: m, ...source, to };
}

/** The marking in its new space, with the `rect` converted from `canvas` (canvas units). */
function landed(move: Move, canvas: Rect, min: Size | null): Marking {
  const { space } = move.to;
  return {
    ...move.marking,
    containerId: space.containerId,
    pageId: space.containerId === null ? move.pageId : null,
    rect: fromCanvasRect(space.placement, canvas, space.bounds, min),
  };
}

/**
 * The markings of one set (the same space S to the same space T) in their new space, in the
 * order of `moves`. If at least one draws a component (`minSizeOf` not `null`) and the spaces do
 * not have the same units, the whole set keeps its size in units: each footprint is scaled by
 * `k` around the top-left corner of the set's bounding box (`settleUnits.ts`) and the minimum of
 * the members that have one follows the target density. Otherwise, today's conversion: the same
 * size on screen.
 *
 * A set that lands on the canvas keeps today's conversion if the scaling would leave one of its
 * markings fully inside a container: the next settle would take it in (the canvas has no limit
 * that keeps the scaled `rect` where the geometry put it), and the settle has to be idempotent.
 */
function landSet(
  p: Project,
  moves: readonly Move[],
  options: SettleOptions | undefined,
): Marking[] {
  const { from, to } = moves[0] as Move;
  // The minimum is in pixels of the source density: it follows the target density whenever the
  // two differ, also when `k` is 1 (density × scale equal) and on the fallback to `plain`.
  const ratio = to.units.density / from.units.density;
  const mins = moves.map((move) =>
    minInTarget(options?.minSizeOf?.(move.marking.id) ?? null, ratio),
  );
  const plain = () => moves.map((move, i) => landed(move, move.canvas, mins[i] ?? null));
  const k = unitsFactor(from.units, to.units);
  if (!isScaled(k) || mins.every((min) => min === null)) return plain();
  const origin = boundingOrigin(moves.map((move) => move.canvas));
  const scaled = moves.map((move, i) =>
    landed(move, scaleAround(origin, move.canvas, k), mins[i] ?? null),
  );
  return takenBackIn(p, scaled) ? plain() : scaled;
}

/** Would the settle take one of these canvas markings into a container? */
function takenBackIn(p: Project, set: readonly Marking[]): boolean {
  return set.some(
    (m) =>
      m.containerId === null &&
      !m.floating &&
      containerContaining(p, m.rect, m.pageId) !== null,
  );
}

/** The space a marking lives in, as a landing: its container (or the canvas) with its units. */
function landingOf(p: Project, m: Pick<Marking, 'containerId' | 'pageId'>): Landing {
  const container =
    m.containerId === null ? undefined : projectIndex(p).containers.get(m.containerId);
  if (container) {
    return {
      key: container.id,
      units: unitsOf(container),
      space: containerSpace(container),
    };
  }
  return { key: canvasKey(m.pageId), units: CANVAS_UNITS, space: CANVAS_SPACE };
}

/**
 * The markings `ids` (all in one space, in array order) taken to the space of `target` (a container, or the
 * canvas of a page), each rectangle converted from its footprint on the canvas. The set keeps its size in
 * component units when the spaces differ and some member draws a component (`minSizeOf`, as `landSet`). It is
 * the conversion the settle does when the geometry changes a space, for a change of space decided by an
 * operation (stage #3087: `setMarkingParent`); it does not settle.
 */
export function relocatedMarkings(
  p: Project,
  ids: ReadonlySet<string>,
  target: Pick<Marking, 'containerId' | 'pageId'>,
  options?: SettleOptions,
): Marking[] {
  const to = landingOf(p, target);
  const moves: Move[] = [];
  p.markings.forEach((marking, index) => {
    if (!ids.has(marking.id)) return;
    moves.push({
      index,
      marking,
      canvas: markingCanvasRectOf(p, marking),
      pageId: target.pageId,
      from: landingOf(p, marking),
      to,
    });
  });
  return moves.length === 0 ? [] : landSet(p, moves, options);
}

/** Groups the moves by the pair (S, T), keeping the order of the first of each pair. */
function setsOf(moves: readonly Move[]): Move[][] {
  const sets = new Map<string, Move[]>();
  for (const move of moves) {
    const key = JSON.stringify([move.from.key, move.to.key]);
    const set = sets.get(key);
    if (set) set.push(move);
    else sets.set(key, [move]);
  }
  return [...sets.values()];
}

/**
 * Settles containment: for each non-floating marking it decides the space (the container that
 * fully contains its rectangle on the canvas, otherwise the canvas) and, if it changed, converts
 * the `rect`; a floating one always goes to the canvas. Then it recomputes the `parentId` of
 * every marking (the smallest one in the same space that contains it) and of every container
 * (the smallest canvas marking that contains its rectangle), with the floating ones out of the
 * relation in both directions.
 *
 * Stable tie-break (stage #549): on ties the current relation holds, and the array only decides
 * a new tie. Equal rectangles follow the current chain of `parentId`s (`chainOrder`; whoever is
 * not in it enters by the array: the earlier one is the outer one). Among candidates of the same
 * area, of each group of equal rectangles the innermost counts, and the current parent stays if
 * it is one of them; otherwise, the one that comes later (`pickParent`). So reordering siblings
 * never changes parents, not even on the next settle. The result depends on the current
 * `parentId` only in those ties.
 *
 * It does not change the order of the arrays. Arrows are not in the relation; they only lose
 * their `points` when one of the endpoints changes space. At the end it reconciles the
 * perspectives and the arrival marks with the result (`options.before` ?? `p` is the project
 * from before). Deterministic and idempotent: with nothing to change it returns `p` as is (the
 * same object).
 *
 * Cost (#882): the parent comes from a spatial index per space (`spaceIndex.ts`), not from a scan
 * of the space; k well-distributed markings cost ~O(k). It stays quadratic only in the
 * degenerate case of many huge markings covering all the others (the index does not prune what
 * covers everything), of many equal rectangles (`chainOrder`) and of rectangles off the grid
 * (zero or tiny width or height).
 */
export function settleHierarchy(p: Project, options?: SettleOptions): Project {
  const settled = releaseStrandedAnchors(settleGeometry(p, options, null), null, p);
  return reconcilePerspectives(options?.before ?? p, settled);
}

/**
 * The markings of the settle: the list is only copied on the first swap (it almost never changes
 * entirely).
 */
interface MarkingList {
  readonly items: () => readonly Marking[];
  readonly at: (i: number) => Marking;
  readonly set: (i: number, m: Marking) => void;
  readonly copied: () => boolean;
}

function markingList(source: readonly Marking[]): MarkingList {
  let copy: Marking[] | null = null;
  return {
    items: () => copy ?? source,
    at: (i) => (copy ?? source)[i] as Marking,
    set: (i, m) => {
      copy ??= [...source];
      copy[i] = m;
    },
    copied: () => copy !== null,
  };
}

/** The state of a settle. */
interface Work {
  readonly p: Project;
  readonly options: SettleOptions | undefined;
  readonly list: MarkingList;
  /** Markings that changed space: the arrow attached to them loses its waypoints. */
  readonly moved: Set<string>;
  /** Indices of those that changed space (the new space needs to know they arrived). */
  readonly landed: number[];
  /** Spaces settled in full; `null` = all. */
  readonly full: Set<string | null> | null;
  /** What changed in each space settled only in what the change touches. */
  readonly dirty: Map<string | null, Dirty>;
  /** The positions and boxes of each space's markings (`settlePositions.ts`). */
  readonly table: TableHolder;
  /** Positions (ascending) of the markings the operation touched: their stored box is not valid. */
  touched: readonly number[];
  /** The materialized markings: never a parent by geometry, they keep their stored parent. */
  readonly materialized: ReadonlySet<string>;
  /** The stored parents of the materialized markings, as the operation left them. */
  readonly structure: Structure;
  /** The materialized markings of the project from before the operation (`delta` only). */
  readonly wasMaterialized: ReadonlySet<string>;
}

/**
 * The position table of `before`, when it holds for `next`, and the spaces the settle found by
 * scanning.
 */
interface TableHolder {
  readonly known: PositionTable | undefined;
  readonly built: Map<string | null, SpaceEntry>;
  /**
   * Some marking changed space in the settle: the previous table no longer holds for the result.
   */
  moved?: boolean;
  /**
   * Positions of the markings the operation touched (changed or changed space), from the clipping.
   */
  touched?: readonly number[];
}

/**
 * The stored structure of the project's materialized markings. Only a materialized marking has a stored parent to
 * resolve by id, so a project with none never builds the index here (a plain creation settles without it). A version
 * that follows a recent one by a few markings derives its structure from that one (`settleStructureDerive.ts`).
 */
function structureOf(p: Project, materialized: ReadonlySet<string>): Structure {
  return derivedStructure(p.markings, materialized, p.specializations, () =>
    markingsById(p),
  );
}

/**
 * The settle of geometry and containment, without the perspectives. With `delta` (`settleFrom`),
 * only what the operation touched: the whole spaces that `delta.full` lists and, in the others,
 * the markings that fit in a rectangle that changed (`settleLocal`); the rest keeps the same
 * objects. Without `delta`, the whole project.
 */
function settleGeometry(
  p: Project,
  options: SettleOptions | undefined,
  delta: SettleDelta | null,
  table: TableHolder = { known: undefined, built: new Map() },
): Project {
  if (delta !== null && delta.changed.length + delta.old.length + delta.full.size === 0) {
    return p;
  }
  const materialized = materializedIds(p);
  const w: Work = {
    p,
    options,
    list: markingList(p.markings),
    moved: new Set(),
    landed: [],
    full: delta === null ? null : new Set(delta.full),
    dirty: new Map(),
    table,
    touched: [],
    materialized,
    structure: structureOf(p, materialized),
    wasMaterialized: delta?.wasMaterialized ?? materialized,
  };
  dropInvalidParents(w);
  moveToSpaces(w, delta);
  if (delta !== null) {
    collectDirty(w, delta);
    table.touched = w.touched;
  }
  const containers = settleParents(w);
  if (!w.list.copied() && containers === p.containers) return p;
  const markings = w.list.items() as Marking[];
  return clearArrowRoutes({ ...p, markings, containers }, w.moved);
}

/**
 * A materialized marking whose stored parent is invalid (missing, floating, decorative, in a cycle, in
 * another space or page) loses it and its slot, and keeps its rectangle (stage #3087, decision 3).
 */
function dropInvalidParents(w: Work): void {
  for (const i of w.structure.invalid) {
    w.list.set(i, { ...withoutSlot(w.list.at(i)), parentId: null });
  }
}

/**
 * Indices of the markings that need the space checked: those that changed, those of the whole
 * spaces and the ones that just lost an invalid parent (they take their space by geometry).
 */
function spaceCandidates(w: Work, delta: SettleDelta | null): Iterable<number> {
  const list = w.list.items();
  if (delta === null) return list.keys();
  const out = new Set(delta.changed);
  for (const i of w.structure.invalid) out.add(i);
  if (delta.full.size > 0) {
    list.forEach((m, i) => {
      if (delta.full.has(m.containerId)) out.add(i);
    });
  }
  return out;
}

/**
 * Takes each marking to the space the geometry gives it (the container that contains it, otherwise
 * the canvas), in two passes over the same candidates: the target of each one, and then the
 * conversion, set by set (`landSet`), so the clipped settle and the whole one give the same result.
 * A materialized marking with a valid stored parent decides nothing: it goes where its parent goes
 * (`followMoves`).
 */
function moveToSpaces(w: Work, delta: SettleDelta | null): void {
  const lookup = containerLookup(w.p.containers);
  const moves: Move[] = [];
  for (const i of spaceCandidates(w, delta)) {
    const m = w.list.at(i);
    if (w.structure.followers.has(m.id)) continue;
    const move = moveOf(w.p, m, i, lookup);
    if (move !== null) moves.push(move);
  }
  moves.push(...followMoves(w, moves));
  const lands = new Map<number, Marking>();
  for (const set of setsOf(moves)) {
    landSet(w.p, set, w.options).forEach((next, k) =>
      lands.set((set[k] as Move).index, next),
    );
  }
  for (const move of moves) {
    const next = lands.get(move.index) as Marking;
    w.list.set(move.index, next);
    if (next.containerId === move.marking.containerId) continue;
    w.moved.add(move.marking.id);
    w.landed.push(move.index);
    w.table.moved = true;
    // Those on the canvas live in the space that is settled in full because of the containers'
    // parents.
    if (next.containerId === null) w.full?.add(null);
  }
}

/**
 * The moves of the materialized markings that travel with an anchor that changes space: the same
 * target, their own footprint (their rectangle may stay outside the space they leave).
 */
function followMoves(w: Work, moves: readonly Move[]): Move[] {
  const { followers } = w.structure;
  if (moves.length === 0 || followers.size === 0) return [];
  const anchored = new Map(moves.map((move) => [move.marking.id, move]));
  const out: Move[] = [];
  w.list.items().forEach((m, index) => {
    if (!followers.has(m.id)) return;
    const move = anchored.get(anchorOf(w.structure, m.id));
    if (move === undefined) return;
    const placement = move.from.space.placement;
    const canvas = m.containerId === null ? m.rect : toCanvasRect(placement, m.rect);
    out.push({ ...move, index, marking: m, canvas });
  });
  return out;
}

/**
 * Whoever finds the container by id. The id map is built on the first query and reused for the
 * rest of the settle, so it is never worse than one linear search and never searches per
 * candidate.
 */
function containerLookup(list: readonly ProjectContainer[]): ContainerLookup {
  let byId: Map<string, ProjectContainer> | null = null;
  return (id) => {
    if (byId === null) {
      // With repeated ids (invalid project) the first one holds, as in the project index.
      byId = new Map();
      for (const c of list) if (!byId.has(c.id)) byId.set(c.id, c);
    }
    return byId.get(id);
  };
}

/**
 * Stores, per space settled only in part, what changed in it (rectangles from before and after).
 */
function collectDirty(w: Work, delta: SettleDelta): void {
  const dirtyOf = (m: Marking): Dirty | null => {
    if (m.floating || w.full?.has(m.containerId)) return null;
    let dirty = w.dirty.get(m.containerId);
    if (!dirty) w.dirty.set(m.containerId, (dirty = { rects: [], seeds: [] }));
    return dirty;
  };
  w.touched = [...new Set([...delta.changed, ...w.landed])].sort((a, b) => a - b);
  // A materialized marking is no candidate of any parent: what it covers does not depend on it.
  // The old rectangle counts by the nature the marking had before the operation.
  for (const m of delta.old) {
    if (!w.wasMaterialized.has(m.id)) dirtyOf(m)?.rects.push(m.rect);
  }
  for (const i of w.touched) {
    const m = w.list.at(i);
    if (w.materialized.has(m.id)) continue;
    const dirty = dirtyOf(m);
    dirty?.rects.push(m.rect);
    dirty?.seeds.push(i);
  }
}

/** Key of the canvas space of a page (a container id never starts with a NUL). */
function canvasKey(pageId: string | null): string {
  return `\0page:${pageId ?? ''}`;
}

/** Key of the space of a marking: its container, or the canvas of its page. */
function spaceKey(m: Marking): string {
  return m.containerId ?? canvasKey(m.pageId);
}

/**
 * Decides the parents: the whole spaces (and the containers', if the canvas is one of them) and
 * the rest only in what was touched.
 */
function settleParents(w: Work): readonly ProjectContainer[] {
  if (w.full === null) return settleFullSpaces(w, null);
  const full = new Set(w.full);
  for (const [space, dirty] of w.dirty) {
    if (!settleLocal(w, space, dirty)) full.add(space);
  }
  return settleFullSpaces(w, full);
}

/**
 * Settles in full the spaces of `spaces` (`null` = all): each marking's parent comes from the
 * space's spatial index and, if the canvas is one of them, each container's parent too. A
 * floating one never has a parent.
 */
function settleFullSpaces(
  w: Work,
  spaces: ReadonlySet<string | null> | null,
): readonly ProjectContainer[] {
  if (spaces !== null && spaces.size === 0) return w.p.containers;
  const inSpaces = (id: string | null) => spaces === null || spaces.has(id);
  const list = w.list.items();
  // Markings per space, with the index in the array; the rank resolves the equal-rectangle tie.
  // The canvas is one space per page (`canvasKey`).
  const bySpace = new Map<string, Entry[]>();
  const patches: Entry[] = [];
  list.forEach((m, i) => {
    if (!inSpaces(m.containerId)) return;
    if (m.floating) {
      if (needsReparent(m, null)) patches.push({ m: reparented(m, null), i });
      return;
    }
    // A materialized marking keeps its stored parent (`dropInvalidParents` took the invalid ones).
    if (w.materialized.has(m.id)) return;
    const key = spaceKey(m);
    const group = bySpace.get(key);
    if (group) group.push({ m, i });
    else bySpace.set(key, [{ m, i }]);
  });
  const ranks = new Map<string, number>();
  for (const group of bySpace.values()) equalRectRanks(group, ranks);
  const rankOf = (id: string) => ranks.get(id) ?? -1;

  // Spatial index of each space, built when someone asks (`docs/ARCHITECTURE.md`).
  const indexes = new Map<string, RectIndex<Entry>>();
  const indexOf = (key: string): RectIndex<Entry> => {
    let index = indexes.get(key);
    if (!index) {
      index = buildRectIndex(bySpace.get(key) ?? [], (e) => e.m.rect);
      indexes.set(key, index);
    }
    return index;
  };
  for (const [space, group] of bySpace) {
    for (const e of group) {
      const parentId = markingParent(indexOf(space), e.m, rankOf);
      if (needsReparent(e.m, parentId))
        patches.push({ m: reparented(e.m, parentId), i: e.i });
    }
  }
  const containers = inSpaces(null)
    ? settleContainerParents(w.p.containers, (c) => indexOf(canvasKey(c.pageId)), rankOf)
    : w.p.containers;
  for (const e of patches) w.list.set(e.i, e.m);
  return containers;
}

/**
 * Parent of a container: the smallest canvas marking (not floating, not decorative) that contains its rectangle.
 */
function settleContainerParents(
  list: readonly ProjectContainer[],
  canvasIndexOf: (c: ProjectContainer) => RectIndex<Entry>,
  rankOf: (id: string) => number,
): readonly ProjectContainer[] {
  let changed = false;
  const out = list.map((c) => {
    const rect = imageCanvasRect(c, c.placement);
    // Only the canvas markings of the container's own page can contain it.
    const candidates = canvasIndexOf(c)
      .containing(rect, EPSILON)
      .filter((e) => !e.m.decorative && containsRectApprox(e.m.rect, rect));
    const parentId = pickParent(candidates, c.parentId, rankOf);
    if (parentId === c.parentId) return c;
    changed = true;
    return { ...c, parentId };
  });
  return changed ? out : list;
}

/**
 * Settles only the markings of space `space` that fit in a rectangle that changed
 * (`localParents`). Returns `false`, touching nothing, when there are many: the space is then
 * settled in full.
 */
function settleLocal(w: Work, space: string | null, dirty: Dirty): boolean {
  const patches = localParents(
    w.list.items(),
    entryOf(w, space),
    dirty,
    w.touched,
    w.materialized,
  );
  if (patches === null) return false;
  for (const e of patches) w.list.set(e.i, e.m);
  return true;
}

/**
 * What is known about the space: the previous one, if it holds, or a scan (done once per settle).
 */
function entryOf(w: Work, space: string | null): SpaceEntry {
  const hit = w.table.known?.get(space) ?? w.table.built.get(space);
  if (hit) return hit;
  const entry = scanSpaceEntry(w.list.items(), space);
  w.table.built.set(space, entry);
  return entry;
}

/**
 * The parent of `m` among the markings of its space (the index gives those that may contain it).
 */
function markingParent(
  index: RectIndex<Entry>,
  m: Marking,
  rankOf: (id: string) => number,
): string | null {
  const own = rankOf(m.id);
  const candidates = index
    .containing(m.rect)
    .filter((c) => !c.m.decorative && canContain(c.m.rect, rankOf(c.m.id), m.rect, own));
  return pickParent(candidates, m.parentId, rankOf);
}

/**
 * Clears the waypoints of the arrows attached to any of the `markingIds` markings, which changed
 * space (decision (d): the `points` live in the space of the two endpoints, and converting the
 * route does not exist; the arrow goes back to the default edge-to-edge). With nothing to clear
 * it returns `p`.
 */
export function clearArrowRoutes(p: Project, markingIds: ReadonlySet<string>): Project {
  if (markingIds.size === 0) return p;
  let cleared = false;
  const arrows = p.arrows.map((a) => {
    if (a.points.length === 0 || !(markingIds.has(a.from) || markingIds.has(a.to))) {
      return a;
    }
    cleared = true;
    return { ...a, points: [] };
  });
  return cleared ? { ...p, arrows } : p;
}

/** Settles, unless the operation is a gesture preview (`settle: false`). */
export function settleIf(p: Project, options?: SettleOptions): Project {
  return options?.settle === false ? p : settleHierarchy(p, options);
}

/**
 * Settles the result `next` of an operation that started from `before` (except `settle: false`):
 * the perspectives are reconciled with the difference between the two. An explicit
 * `options.before` (the operation called by another, or the end of a gesture) takes precedence
 * over the `before` here.
 *
 * Only what the operation touched is settled: `settleDelta` compares the markings and containers
 * of the two projects, `delta.full` names the spaces settled in full and `dirty` collects what
 * changed in the others, which `settleLocal` settles clipped to that. The rest of the project
 * keeps the same objects. The result is that of the full settle (`settleHierarchy(next)`) of an
 * already settled `before`, which is what every model operation receives (and what reading a
 * `mapping.json` gives, through `deserializeParsed`).
 *
 * When the settle changed neither array and the reference is `before`, the reconciliation
 * reuses the first delta: `settleDelta` only compares those two arrays, so a second one would
 * be equal.
 */
export function settleFrom(
  before: Project,
  next: Project,
  options?: SettleOptions,
): Project {
  if (options?.settle === false) return next;
  const merged = { before, ...options };
  const delta = settleDelta(before, next);
  const table: TableHolder = {
    known: delta?.stable ? knownPositions(before.markings) : undefined,
    built: new Map(),
  };
  const geometry = settleGeometry(next, merged, delta, table);
  rememberTable(before, geometry, delta, table);
  const touched = delta === null ? null : (table.touched ?? []);
  const settled = releaseStrandedAnchors(geometry, touched, before);
  const reference = merged.before ?? next;
  const known = reusableDelta(reference, before, next, settled, delta);
  return reconcileSettled(reference, settled, known);
}

/**
 * The first delta, when the reconciliation can reuse it: the reference is `before` and the settle
 * kept `next`'s markings and containers arrays (the only thing `settleDelta` reads; see its doc
 * comment, which this relies on).
 */
function reusableDelta(
  reference: Project,
  before: Project,
  next: Project,
  settled: Project,
  delta: SettleDelta | null,
): { readonly delta: SettleDelta | null } | undefined {
  const same =
    reference === before &&
    settled !== before &&
    settled.markings === next.markings &&
    settled.containers === next.containers;
  return same ? { delta } : undefined;
}

/** Members of a marking: the markings and containers whose parent it is, in array order. */
export function membersOf(
  p: Project,
  markingId: string,
): {
  readonly markings: readonly Marking[];
  readonly containers: readonly ProjectContainer[];
} {
  const index = projectIndex(p);
  return {
    markings: index.children.get(markingId) ?? [],
    containers: index.containersByParent.get(markingId) ?? [],
  };
}
