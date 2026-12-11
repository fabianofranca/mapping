import { fail } from './errors';
import {
  deriveAnnotationGroup,
  deriveMarkingGroup,
  derivePageOf,
  diffItems,
  type AnnotationGroup,
  type MarkingGroup,
} from './indexDerive';
import { layered } from './layeredMap';
import type { Spec, SpecLayer } from './spec';
import type { ResolvedType } from './specLookup';
import type {
  Annotation,
  Arrow,
  Entry,
  Layer,
  Marking,
  Page,
  Perspective,
  Project,
  ProjectContainer,
  ProjectSpecialization,
  Style,
} from './types';

// Project index (docs/ARCHITECTURE.md, "Performance"): maps by id and groupings built once
// per project version. Since the project is immutable, the version is the object itself:
// the `WeakMap` returns the same index while it exists and releases it along with
// it. It works the same in the browser and in Node.

/** A root's group (v16): it and everything whose membership chain ends in it. */
export interface RootMembers {
  readonly markings: readonly Marking[];
  readonly containers: readonly ProjectContainer[];
}

export interface ProjectIndex {
  readonly layers: ReadonlyMap<string, Layer>;
  readonly containers: ReadonlyMap<string, ProjectContainer>;
  readonly markings: ReadonlyMap<string, Marking>;
  /** Arrows by id (v13). Ids share the same space as the markings'. */
  readonly arrows: ReadonlyMap<string, Arrow>;
  /**
   * Arrows attached to each marking, in array order: each arrow appears under the origin (`from`)
   * and under the destination (`to`); an arrow from a marking to itself (invalid project) appears once.
   */
  readonly arrowsByMarking: ReadonlyMap<string, readonly Arrow[]>;
  /**
   * Markings anchored to each target (v20, `anchor.to`), in array order. Only those with an anchor;
   * the target may not even exist (invalid project).
   */
  readonly anchoredBy: ReadonlyMap<string, readonly Marking[]>;
  /** Anchor target of each anchored marking (`anchor.to`); those without an anchor have no entry. */
  readonly anchorOf: ReadonlyMap<string, string>;
  readonly annotations: ReadonlyMap<string, Annotation>;
  /** Tuples of each annotation, by id. */
  readonly entries: ReadonlyMap<string, ReadonlyMap<string, Entry>>;
  /** Direct children of each marking (key `null` = no parent), in array order. */
  readonly children: ReadonlyMap<string | null, readonly Marking[]>;
  /**
   * Containers of each canvas marking (v13; key `null` = containers with no parent), in array
   * order. Together with `children`, they are the members of a marking (`membersOf`).
   */
  readonly containersByParent: ReadonlyMap<string | null, readonly ProjectContainer[]>;
  /**
   * The markings of each space, in array order: key = `containerId`, and `null` = the canvas (every page's markings
   * together). A pass over one space reads its list, not the whole project.
   */
  readonly markingsBySpace: ReadonlyMap<string | null, readonly Marking[]>;
  /** Canvas markings with no parent (floating ones included), in array order. */
  readonly canvasRoots: readonly Marking[];
  /**
   * Root of each container and marking (v16, perspectives): the container or the canvas marking
   * with no parent (floating included) where the membership chain ends. A container with no parent,
   * a floating one and a canvas marking with no parent are their own root. Container and marking
   * ids share the map. In a cycle (invalid project) everything in the chain gets the node where
   * it closes.
   */
  readonly rootOf: ReadonlyMap<string, string>;
  /**
   * `rootOf` of each container, by position: the root of `p.containers[i]`. A repeated id takes
   * the root of that id. It lets a pass over the containers skip hashing each id.
   */
  readonly containerRoots: readonly string[];
  /** The root of `p.markings[i]`, by position (like `containerRoots`). */
  readonly markingRoots: readonly string[];
  /**
   * The root of the marking that `p.annotations[i].markingId` points to, by position; `null` when
   * the target is not a marking (an arrow, or an id that does not exist in an invalid project).
   * It lets a pass over the annotations skip reading each annotation and hashing its target.
   */
  readonly annotationRoots: readonly (string | null)[];
  /**
   * Everything that has a root (it included), by root id, in array order. Every root
   * has an entry, even with nobody else.
   */
  readonly rootMembers: ReadonlyMap<string, RootMembers>;
  /** Root ids: containers with no parent (array order), then `canvasRoots`. */
  readonly roots: readonly string[];
  /**
   * The page of each container, marking (a container marking's is its container's) and arrow
   * (the one of its origin), by id (v21). Whatever has no known page (invalid project) has no entry.
   */
  readonly pageOf: ReadonlyMap<string, string>;
  /** The ids of `roots` on each page, in `roots` order. Every page of the project has an entry. */
  readonly rootsByPage: ReadonlyMap<string, readonly string[]>;
  /** Pages by id. */
  readonly pages: ReadonlyMap<string, Page>;
  /** Variant groups by group id (v26): the members in project order, a group of one included. */
  readonly variantGroups: ReadonlyMap<string, readonly ProjectContainer[]>;
  /**
   * The other members of each container's variant group (v26), in project order; only containers whose
   * group has two or more members have an entry (a group of one gives nothing).
   */
  readonly variantsOf: ReadonlyMap<string, readonly ProjectContainer[]>;
  /** "For everyone" perspectives that have each root, in `perspectives` order. */
  readonly perspectivesByRoot: ReadonlyMap<string, readonly Perspective[]>;
  /** Annotations of each marking, in project order. */
  readonly annotationsByMarking: ReadonlyMap<string, readonly Annotation[]>;
  /** Annotations linked directly to each owner, in project order. */
  readonly annotationsByOwner: ReadonlyMap<string, readonly Annotation[]>;
  readonly specializations: ReadonlyMap<string, ProjectSpecialization>;
  /** Types of the loaded specializations, by `typeKey(specId, typeId)`. */
  readonly types: ReadonlyMap<string, ResolvedType>;
  /** Layers of the loaded specializations, by `typeKey(specId, layerId)`. */
  readonly specLayers: ReadonlyMap<string, SpecLayer>;
  /** Project layer created from each specialization layer, by `typeKey(specId, layerId)`. */
  readonly layersBySpecLayer: ReadonlyMap<string, Layer>;
  /** Type styles by id (v30). */
  readonly styles: ReadonlyMap<string, Style>;
  /** Type styles of each type, by `typeKey(specId, typeId)`, in project order (v30). */
  readonly stylesByType: ReadonlyMap<string, readonly Style[]>;
  /** The annotations that use each style, by style id, in project order (v30). */
  readonly usersByStyle: ReadonlyMap<string, readonly Annotation[]>;
}

/** Composite specialization + id (type or layer) key of the index maps. */
export function typeKey(specId: string, id: string): string {
  return `${specId}\u0000${id}`;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Map by id; with repeated ids the first wins, as in `find`. */
function byId<T extends { readonly id: string }>(list: readonly T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of list) if (!map.has(item.id)) map.set(item.id, item);
  return map;
}

function indexSpec(
  specId: string,
  spec: Spec,
  types: Map<string, ResolvedType>,
  specLayers: Map<string, SpecLayer>,
): void {
  for (const layer of spec.layers) {
    // Ids are unique in the specialization; if they repeat, the first wins (as in `find`).
    const layerKey = typeKey(specId, layer.id);
    if (!specLayers.has(layerKey)) specLayers.set(layerKey, layer);
    for (const type of layer.annotationTypes) {
      const key = typeKey(specId, type.id);
      if (!types.has(key)) types.set(key, { spec, layer, type });
    }
  }
}

/**
 * The node above `id` in the membership chain, or `null` if `id` is a root (container with no
 * parent, canvas marking with no parent, floating) or the node above does not exist (invalid
 * project). Above a container marking is the container; above a container, its parent marking.
 */
function upperNode(
  id: string,
  containers: ReadonlyMap<string, ProjectContainer>,
  markings: ReadonlyMap<string, Marking>,
): string | null {
  const c = containers.get(id);
  const m = c ? undefined : markings.get(id);
  const up = c ? c.parentId : m && !m.floating ? (m.containerId ?? m.parentId) : null;
  if (up === null) return null;
  return containers.has(up) || markings.has(up) ? up : null;
}

/** Root of each node, without recursion (deep chains) and without hanging on a cycle. */
function computeRootOf(
  ids: Iterable<string>,
  upper: (id: string) => string | null,
): Map<string, string> {
  const rootOf = new Map<string, string>();
  for (const start of ids) {
    if (rootOf.has(start)) continue;
    const path = new Set<string>();
    let current = start;
    let root: string | undefined;
    while (root === undefined) {
      const known = rootOf.get(current);
      if (known !== undefined || path.has(current)) {
        root = known ?? current;
        continue;
      }
      path.add(current);
      const up = upper(current);
      if (up === null) root = current;
      else current = up;
    }
    for (const id of path) rootOf.set(id, root);
  }
  return rootOf;
}

function rootGroups(
  p: Project,
  containers: ReadonlyMap<string, ProjectContainer>,
  markings: ReadonlyMap<string, Marking>,
  canvasRoots: readonly Marking[],
): Pick<
  ProjectIndex,
  | 'rootOf'
  | 'containerRoots'
  | 'markingRoots'
  | 'annotationRoots'
  | 'rootMembers'
  | 'roots'
  | 'perspectivesByRoot'
> {
  const upper = (id: string) => upperNode(id, containers, markings);
  const rootOf = computeRootOf(
    [...p.containers.map((c) => c.id), ...p.markings.map((m) => m.id)],
    upper,
  );
  const groups = new Map<
    string,
    { markings: Marking[]; containers: ProjectContainer[] }
  >();
  const groupOf = (root: string) => {
    let group = groups.get(root);
    if (!group) groups.set(root, (group = { markings: [], containers: [] }));
    return group;
  };
  const containerRoots: string[] = [];
  const markingRoots: string[] = [];
  for (const c of p.containers) {
    const root = rootOf.get(c.id) as string;
    containerRoots.push(root);
    groupOf(root).containers.push(c);
  }
  for (const m of p.markings) {
    const root = rootOf.get(m.id) as string;
    markingRoots.push(root);
    groupOf(root).markings.push(m);
  }
  // Annotations of a marking usually come together: the last target's root is reused instead of looked up again.
  const annotationRoots: (string | null)[] = [];
  let lastTarget: string | undefined;
  let lastRoot: string | null = null;
  for (const a of p.annotations) {
    if (a.markingId !== lastTarget) {
      lastTarget = a.markingId;
      lastRoot = markings.has(lastTarget) ? (rootOf.get(lastTarget) as string) : null;
    }
    annotationRoots.push(lastRoot);
  }

  const roots = [
    ...p.containers.filter((c) => c.parentId === null).map((c) => c.id),
    ...canvasRoots.map((m) => m.id),
  ];
  const perspectivesByRoot = new Map<string, Perspective[]>();
  for (const perspective of p.perspectives) {
    for (const root of new Set(perspective.items.map((item) => item.root))) {
      push(perspectivesByRoot, root, perspective);
    }
  }
  return {
    rootOf,
    containerRoots,
    markingRoots,
    annotationRoots,
    rootMembers: groups,
    roots,
    perspectivesByRoot,
  };
}

/** The page of each container, marking and arrow (a marking inside a container has its container's; an arrow, its `from`'s). */
function itemPages(
  p: Project,
  containers: ReadonlyMap<string, ProjectContainer>,
  markings: ReadonlyMap<string, Marking>,
): Map<string, string> {
  const pageOf = new Map<string, string>();
  for (const c of p.containers) pageOf.set(c.id, c.pageId);
  for (const m of p.markings) {
    const page =
      m.containerId === null ? m.pageId : containers.get(m.containerId)?.pageId;
    if (page !== undefined && page !== null) pageOf.set(m.id, page);
  }
  for (const a of p.arrows) {
    const page = markings.has(a.from) ? pageOf.get(a.from) : undefined;
    if (page !== undefined) pageOf.set(a.id, page);
  }
  return pageOf;
}

/** The roots on each page, in `roots` order; every page of the project has an entry (v21). */
function rootsOnPages(
  p: Project,
  roots: readonly string[],
  pageOf: ReadonlyMap<string, string>,
): Map<string, string[]> {
  const rootsByPage = new Map<string, string[]>(p.pages.map((g) => [g.id, []]));
  for (const id of roots) {
    const page = pageOf.get(id);
    if (page !== undefined) push(rootsByPage, page, id);
  }
  return rootsByPage;
}

/** The members of each variant group, by group id, in project order (a group of one included). */
function groupVariants(p: Project): Map<string, readonly ProjectContainer[]> {
  const groups = new Map<string, ProjectContainer[]>();
  for (const c of p.containers)
    if (c.variantGroup != null) push(groups, c.variantGroup, c);
  return groups;
}

/** The other members of each variant group, by container id (a group of one has no entry). */
function variantsOfGroups(
  groups: ReadonlyMap<string, readonly ProjectContainer[]>,
): Map<string, readonly ProjectContainer[]> {
  const variantsOf = new Map<string, readonly ProjectContainer[]>();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    for (const c of members)
      variantsOf.set(
        c.id,
        members.filter((m) => m !== c),
      );
  }
  return variantsOf;
}

type RootGroup = ReturnType<typeof rootGroups>;

function buildMarkingGroup(p: Project): MarkingGroup {
  const children = new Map<string | null, Marking[]>();
  const canvasRoots: Marking[] = [];
  const anchoredBy = new Map<string, Marking[]>();
  const anchorOf = new Map<string, string>();
  const bySpace = new Map<string | null, Marking[]>();
  for (const m of p.markings) {
    push(children, m.parentId, m);
    push(bySpace, m.containerId, m);
    if (m.containerId === null && m.parentId === null) canvasRoots.push(m);
    if (m.anchor != null) {
      push(anchoredBy, m.anchor.to, m);
      anchorOf.set(m.id, m.anchor.to);
    }
  }
  return {
    markings: byId(p.markings),
    children,
    canvasRoots,
    anchoredBy,
    anchorOf,
    bySpace,
  };
}

function buildAnnotationGroup(p: Project): AnnotationGroup {
  const annotationsByMarking = new Map<string, Annotation[]>();
  for (const a of p.annotations) push(annotationsByMarking, a.markingId, a);
  return { annotations: byId(p.annotations), annotationsByMarking };
}

function arrowsByEnd(arrows: readonly Arrow[]): Map<string, Arrow[]> {
  const arrowsByMarking = new Map<string, Arrow[]>();
  for (const a of arrows) {
    push(arrowsByMarking, a.from, a);
    if (a.to !== a.from) push(arrowsByMarking, a.to, a);
  }
  return arrowsByMarking;
}

function containersByParentOf(
  containers: readonly ProjectContainer[],
): Map<string | null, ProjectContainer[]> {
  const byParent = new Map<string | null, ProjectContainer[]>();
  for (const c of containers) push(byParent, c.parentId, c);
  return byParent;
}

function layersBySpecLayerOf(layers: readonly Layer[]): Map<string, Layer> {
  const bySpecLayer = new Map<string, Layer>();
  for (const l of layers) {
    if (!l.spec) continue;
    const key = typeKey(l.spec.specId, l.spec.layerId);
    if (!bySpecLayer.has(key)) bySpecLayer.set(key, l);
  }
  return bySpecLayer;
}

function specTablesOf(specializations: readonly ProjectSpecialization[]): SpecTables {
  const types = new Map<string, ResolvedType>();
  const specLayers = new Map<string, SpecLayer>();
  for (const s of specializations) {
    // The applied specialization's id is the one layers and annotations use.
    if (s.spec) indexSpec(s.id, s.spec, types, specLayers);
  }
  return { types, specLayers };
}

interface SpecTables {
  readonly types: ReadonlyMap<string, ResolvedType>;
  readonly specLayers: ReadonlyMap<string, SpecLayer>;
}

/**
 * The parts of an index that depend on one array of the project and that a recent version already holds: when the array
 * is the same, so is the part (the map, not a copy of it).
 */
const SHARED_PARTS: readonly (readonly [string, (p: Project) => unknown])[] = [
  ['layers', (p) => p.layers],
  ['containers', (p) => p.containers],
  ['arrows', (p) => p.arrows],
  ['specializations', (p) => p.specializations],
  ['containersByParent', (p) => p.containers],
  ['arrowsByMarking', (p) => p.arrows],
  ['pages', (p) => p.pages],
  ['variantGroups', (p) => p.containers],
  ['variantsOf', (p) => p.containers],
  ['specTables', (p) => p.specializations],
  ['layersBySpecLayer', (p) => p.layers],
  ['styles', (p) => p.styles],
  ['stylesByType', (p) => p.styles],
];

type Parts = Record<string, unknown>;

/**
 * The index of one project version. Every field is built the first time it is read (a pass over the project that reads
 * a few fields does not pay for the others), and a version that follows a recent one by a few items starts with the
 * parts of the recent index it can derive in O(change) (`indexDerive.ts`).
 */
class LazyIndex implements ProjectIndex {
  constructor(
    private readonly p: Project,
    private readonly parts: Parts,
  ) {}

  /** The parts already built, for the next version to derive from. */
  built(): Parts {
    return this.parts;
  }

  get project(): Project {
    return this.p;
  }

  private memo<T>(key: string, build: () => T): T {
    if (key in this.parts) return this.parts[key] as T;
    const value = build();
    this.parts[key] = value;
    return value;
  }

  private markingGroup(): MarkingGroup {
    return this.memo('markingGroup', () => buildMarkingGroup(this.p));
  }

  private annotationGroup(): AnnotationGroup {
    return this.memo('annotationGroup', () => buildAnnotationGroup(this.p));
  }

  private rootGroup(): RootGroup {
    return this.memo('rootGroup', () =>
      rootGroups(this.p, this.containers, this.markings, this.canvasRoots),
    );
  }

  private specTables(): SpecTables {
    return this.memo('specTables', () => specTablesOf(this.p.specializations));
  }

  get layers() {
    return this.memo('layers', () => byId(this.p.layers));
  }
  get containers() {
    return this.memo('containers', () => byId(this.p.containers));
  }
  get markings() {
    return this.markingGroup().markings;
  }
  get arrows() {
    return this.memo('arrows', () => byId(this.p.arrows));
  }
  get arrowsByMarking() {
    return this.memo('arrowsByMarking', () => arrowsByEnd(this.p.arrows));
  }
  get anchoredBy() {
    return this.markingGroup().anchoredBy;
  }
  get anchorOf() {
    return this.markingGroup().anchorOf;
  }
  get annotations() {
    return this.annotationGroup().annotations;
  }
  get entries() {
    return this.memo('entries', () => {
      const entries = new Map<string, ReadonlyMap<string, Entry>>();
      for (const a of this.p.annotations) {
        if (!entries.has(a.id)) entries.set(a.id, byId(a.entries));
      }
      return entries;
    });
  }
  get children() {
    return this.markingGroup().children;
  }
  get containersByParent() {
    return this.memo('containersByParent', () => containersByParentOf(this.p.containers));
  }
  get markingsBySpace() {
    return this.markingGroup().bySpace;
  }
  get canvasRoots() {
    return this.markingGroup().canvasRoots;
  }
  get rootOf() {
    return this.rootGroup().rootOf;
  }
  get containerRoots() {
    return this.rootGroup().containerRoots;
  }
  get markingRoots() {
    return this.rootGroup().markingRoots;
  }
  get annotationRoots() {
    return this.rootGroup().annotationRoots;
  }
  get rootMembers() {
    return this.rootGroup().rootMembers;
  }
  get roots() {
    return this.rootGroup().roots;
  }
  get pageOf() {
    return this.memo('pageOf', () => itemPages(this.p, this.containers, this.markings));
  }
  get rootsByPage() {
    return this.memo('rootsByPage', () => rootsOnPages(this.p, this.roots, this.pageOf));
  }
  get pages() {
    return this.memo('pages', () => new Map(this.p.pages.map((g) => [g.id, g])));
  }
  get variantGroups() {
    return this.memo('variantGroups', () => groupVariants(this.p));
  }
  get variantsOf() {
    return this.memo('variantsOf', () => variantsOfGroups(this.variantGroups));
  }
  get perspectivesByRoot() {
    return this.rootGroup().perspectivesByRoot;
  }
  get annotationsByMarking() {
    return this.annotationGroup().annotationsByMarking;
  }
  get annotationsByOwner() {
    return this.memo('annotationsByOwner', () => {
      const byOwner = new Map<string, Annotation[]>();
      for (const a of this.p.annotations) {
        if (a.parentAnnotationId !== null) push(byOwner, a.parentAnnotationId, a);
      }
      return byOwner;
    });
  }
  get specializations() {
    return this.memo('specializations', () => byId(this.p.specializations));
  }
  get types() {
    return this.specTables().types;
  }
  get specLayers() {
    return this.specTables().specLayers;
  }
  get layersBySpecLayer() {
    return this.memo('layersBySpecLayer', () => layersBySpecLayerOf(this.p.layers));
  }
  get styles() {
    return this.memo('styles', () => byId(this.p.styles ?? []));
  }
  get stylesByType() {
    return this.memo('stylesByType', () => {
      const byType = new Map<string, Style[]>();
      for (const s of this.p.styles ?? [])
        push(byType, typeKey(s.type.specId, s.type.typeId), s);
      return byType;
    });
  }
  get usersByStyle() {
    return this.memo('usersByStyle', () => {
      const users = new Map<string, Annotation[]>();
      for (const a of this.p.annotations) {
        if (a.style !== undefined) push(users, a.style, a);
      }
      return users;
    });
  }
}

/** The versions indexed last, newest first: the candidates a new version derives its index from. */
const RECENT_LIMIT = 8;
// Strong references on purpose: a `WeakRef` keeps its target alive until the end of the current job, and a batch runs
// as one job of microtasks, so every intermediate version (and its arrays) would stay alive until the batch ends.
let recent: Project[] = [];
const indexes = new WeakMap<Project, LazyIndex>();

/** The parts of `prev` that `next` can reuse: shared by identity, or derived from the few items that differ. */
function seedParts(prev: LazyIndex, next: Project): Parts {
  const before = prev.project;
  const have = prev.built();
  const parts: Parts = {};
  for (const [key, source] of SHARED_PARTS) {
    if (key in have && source(before) === source(next)) parts[key] = have[key];
  }
  const markings =
    'markingGroup' in have ? diffItems(before.markings, next.markings) : null;
  const group =
    markings && deriveMarkingGroup(have.markingGroup as MarkingGroup, markings);
  if (group) parts.markingGroup = group;
  const annotations =
    'annotationGroup' in have ? diffItems(before.annotations, next.annotations) : null;
  const annotationGroup =
    annotations &&
    deriveAnnotationGroup(have.annotationGroup as AnnotationGroup, annotations);
  if (annotationGroup) parts.annotationGroup = annotationGroup;
  if (
    markings &&
    'pageOf' in have &&
    before.containers === next.containers &&
    before.arrows === next.arrows
  ) {
    const pageOf = derivePageOf(
      have.pageOf as ReadonlyMap<string, string>,
      markings,
      prev.containers,
      (id) => prev.arrowsByMarking.has(id),
    );
    if (pageOf) parts.pageOf = pageOf;
  }
  return parts;
}

function buildLazyIndex(p: Project): LazyIndex {
  let parts: Parts = {};
  for (const candidate of recent) {
    const prev = indexes.get(candidate);
    if (!prev) continue;
    // The newest version wins; an older one only fills what the newer ones could not give.
    parts = { ...seedParts(prev, p), ...parts };
    if ('markingGroup' in parts && 'annotationGroup' in parts) break;
  }
  const index = new LazyIndex(p, parts);
  indexes.set(p, index);
  recent = [p, ...recent].slice(0, RECENT_LIMIT);
  return index;
}

/**
 * Memoizes `fn` by project version: the same version returns the same result
 * (and the same object). It serves derived data that depends on nothing else.
 */
export function memoByProject<T>(fn: (p: Project) => T): (p: Project) => T {
  const cache = new WeakMap<Project, T>();
  return (p) => {
    if (cache.has(p)) return cache.get(p) as T;
    const value = fn(p);
    cache.set(p, value);
    return value;
  };
}

const sharedIdSets = new WeakMap<
  readonly { readonly id: string }[],
  ReadonlySet<string>
>();

/**
 * The ids of a list that the versions of a project share (the containers while a batch creates markings), memoized by
 * the list and not by the version: a lookup by id that needs nothing else builds no index of its own for each version.
 * An entry of `indexes` per version keeps the version and its marking list alive until the next full collection (a
 * scavenge keeps the value of a `WeakMap` entry in the old generation with all it references), and a batch of a thousand
 * creations pays for that in collections. The set holds ids only; it is rebuilt when the list is replaced.
 */
export function sharedIds(list: readonly { readonly id: string }[]): ReadonlySet<string> {
  let ids = sharedIdSets.get(list);
  if (ids === undefined) {
    ids = new Set(list.map((item) => item.id));
    sharedIdSets.set(list, ids);
  }
  return ids;
}

/**
 * Project index, built on the first query of each version. A version that differs from a recent one by a few items
 * shares its parts instead of building them again (`indexDerive.ts`).
 */
export function projectIndex(p: Project): ProjectIndex {
  return indexes.get(p) ?? buildLazyIndex(p);
}

/**
 * The markings by id when no id repeats (a lookup then equals a scan of the list), `null` otherwise: for the callers that
 * read a few markings by id and keep the pass over the list for the rare project with repeated ids.
 */
export function markingsById(p: Project): ReadonlyMap<string, Marking> | null {
  const markings = projectIndex(p).markings;
  return markings.size === p.markings.length ? markings : null;
}

/** The marking `id` through the index (O(1)); fails with `not-found` like `findById(p.markings, id)`. */
export function markingOf(p: Project, id: string): Marking {
  return projectIndex(p).markings.get(id) ?? fail('not-found', id);
}

/** The annotation `id` through the index (O(1)); fails with `not-found` like `findById(p.annotations, id)`. */
export function annotationOf(p: Project, id: string): Annotation {
  return projectIndex(p).annotations.get(id) ?? fail('not-found', id);
}

/** Lists whose id maps `markingIds` derives the next one from: the last few, newest first. */
const ID_RING_LIMIT = 4;
// Strong references on purpose, like `recent` (see `docs/ARCHITECTURE.md`, "Performance": a `WeakRef` would keep every
// intermediate list of a batch alive until the batch ends). The ring holds the lists; the maps hold ids only.
let idRing: {
  readonly list: readonly Marking[];
  readonly ids: ReadonlyMap<string, true>;
}[] = [];
const markingIdMaps = new WeakMap<readonly Marking[], ReadonlyMap<string, true>>();

/** Empties the rings of recent versions: the index's and the marking-id maps' (`releaseRecentProjects`). */
export function clearRecentIndexes(): void {
  recent = [];
  idRing = [];
}

/** The ids of `list` (a repeated id counts once), derived from a recent list when it differs by a few items. */
function markingIds(list: readonly Marking[]): ReadonlyMap<string, true> {
  const known = markingIdMaps.get(list);
  if (known !== undefined) return known;
  let ids: ReadonlyMap<string, true> | undefined;
  for (const prev of idRing) {
    const delta = diffItems(prev.list, list);
    if (delta === null) continue;
    const added = new Map<string, true>();
    for (const m of delta.added) added.set(m.id, true);
    ids = layered(prev.ids, added);
    break;
  }
  ids ??= new Map(list.map((m) => [m.id, true as const]));
  markingIdMaps.set(list, ids);
  idRing = [{ list, ids }, ...idRing].slice(0, ID_RING_LIMIT);
  return ids;
}

/**
 * The id already belongs to a marking, an arrow or a container (`projectIndex` treats them as a
 * single space). It reads maps of ids derived from the previous version's instead of the index or a scan: whoever
 * creates an item at each project version cannot pay for building the index per creation, nor for a pass over the
 * markings. The answer is the scan's.
 */
export function idInUse(p: Project, id: string): boolean {
  return (
    markingIds(p.markings).has(id) ||
    sharedIds(p.arrows).has(id) ||
    sharedIds(p.containers).has(id) ||
    sharedIds(p.pages).has(id)
  );
}
