import { iconPacksUsed, specsUsed } from './crossProjectPaste';
import { fail } from './errors';
import { descendantsOf } from './hierarchy';
import { projectIndex } from './projectIndex';
import type {
  Annotation,
  Layer,
  Marking,
  Project,
  ProjectContainer,
  Style,
} from './types';

// The copy (stage #3249, decisions 1 and 5): what Ctrl+C takes. `copySet` decides the roots, what each carries and
// the kind of the copy; `copySnapshot` freezes all of it with the annotations, the layers and the space each copied
// marking came from, so the paste can create new items after the originals changed or are gone. The project data is
// immutable, so the snapshot holds the records as they were and nothing is cloned. Pure.

/** An item of the copy: a container (`i`) or a marking (`m`). */
export interface CopyRef {
  readonly kind: 'i' | 'm';
  readonly id: string;
}

/**
 * The kind of a copy. `one-space`: every root is a non-floating marking of one space (a container, or the canvas of
 * one page) and none carries a container. `canvas`: every root is at canvas level on one page and the copy carries a
 * container or a note. `mixed`: anything else.
 */
export type CopyKind = 'one-space' | 'canvas' | 'mixed';

/** The space a copied marking came from: its container (the record at the moment of the copy) or the canvas page. */
export interface CopySpace {
  readonly containerId: string | null;
  readonly pageId: string | null;
  readonly container: ProjectContainer | null;
}

/** What a selection copies, before the annotations: the roots, what they carry and the kind. */
export interface CopySet {
  readonly kind: CopyKind;
  /** The copied items without the ones another root carries, in the order they were given. */
  readonly roots: readonly CopyRef[];
  /** The roots' markings and everything they carry (subtrees, the markings of carried containers), in array order. */
  readonly markings: readonly Marking[];
  /** The containers copied: the root ones and the ones a canvas marking wraps (their copies are listed, not made here). */
  readonly containers: readonly ProjectContainer[];
}

/** A specialization the copy uses, as the source project applied it (stage #3869, decision 4). */
export interface CopySpecRef {
  readonly id: string;
  readonly name: string;
  readonly version: number;
}

/** A project icon pack that an `icon` value of the copy cites as `<pack>:<name>` (stage #3869, decision 4). */
export interface CopyIconPack {
  readonly id: string;
  readonly name: string;
}

/** The copy as it was when Ctrl+C ran. */
export interface CopySnapshot extends CopySet {
  /** The annotations of every copied marking, in array order. */
  readonly annotations: readonly Annotation[];
  /** The layers of those annotations, as they were (a free layer may be gone by the time of the paste). */
  readonly layers: readonly Layer[];
  /** The styles those annotations use, as they were: a paste into a project without them writes their values. */
  readonly styles: readonly Style[];
  /** The space of each distinct origin of the copied roots (markings that lived in a container or on a page). */
  readonly spaces: readonly CopySpace[];
  /** The specializations its typed annotations, spec layers and styles use (a paste into another project needs them). */
  readonly specs: readonly CopySpecRef[];
  /** The project icon packs its annotations and styles cite (nested `table` and `object` values included). */
  readonly iconPacks: readonly CopyIconPack[];
}

/** The key of a space: its container, or the canvas of its page. */
export function spaceKey(space: Pick<CopySpace, 'containerId' | 'pageId'>): string {
  return space.containerId ?? `\u0000canvas:${space.pageId ?? ''}`;
}

interface Carried {
  readonly markings: ReadonlySet<string>;
  readonly containers: ReadonlySet<string>;
}

/** The markings of each container, grouped once for the whole copy. */
type ByContainer = ReadonlyMap<string, readonly Marking[]>;

function groupedByContainer(p: Project): ByContainer {
  const groups = new Map<string, Marking[]>();
  for (const m of p.markings) {
    if (m.containerId === null) continue;
    const list = groups.get(m.containerId);
    if (list) list.push(m);
    else groups.set(m.containerId, [m]);
  }
  return groups;
}

/** The containers a canvas marking wraps (through its subtree) and the markings of those containers. */
function wrappedBy(
  p: Project,
  markings: ReadonlySet<string>,
  byContainer: ByContainer,
): Carried {
  const wrapping = projectIndex(p).containersByParent;
  const containers = new Set<string>();
  for (const id of markings) for (const c of wrapping.get(id) ?? []) containers.add(c.id);
  const inside = [...containers].flatMap((id) => byContainer.get(id) ?? []);
  return { markings: new Set(inside.map((m) => m.id)), containers };
}

/** What the root carries (decision 5): a container, its markings; a marking, its subtree and, on the canvas, the containers it wraps. */
function carriedBy(p: Project, root: CopyRef, byContainer: ByContainer): Carried {
  const index = projectIndex(p);
  if (root.kind === 'i') {
    if (!index.containers.has(root.id)) fail('not-found', root.id);
    const own = (byContainer.get(root.id) ?? []).map((m) => m.id);
    return { markings: new Set(own), containers: new Set([root.id]) };
  }
  const marking = index.markings.get(root.id) ?? fail('not-found', root.id);
  const markings = new Set([root.id, ...descendantsOf(p, root.id).map((m) => m.id)]);
  if (marking.containerId !== null) return { markings, containers: new Set() };
  const wrapped = wrappedBy(p, markings, byContainer);
  return {
    markings: new Set([...markings, ...wrapped.markings]),
    containers: wrapped.containers,
  };
}

/** The roots that no other root carries, in the order given, with what each carries. */
function independentRoots(
  p: Project,
  refs: readonly CopyRef[],
): { roots: CopyRef[]; carried: Carried[] } {
  const seen = new Set<string>();
  const unique = refs.filter((r) => {
    const key = `${r.kind}:${r.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const byContainer = groupedByContainer(p);
  const carried = unique.map((r) => carriedBy(p, r, byContainer));
  const roots: CopyRef[] = [];
  const kept: Carried[] = [];
  unique.forEach((root, i) => {
    const inside = unique.some(
      (other, j) =>
        j !== i &&
        (root.kind === 'i'
          ? (carried[j] as Carried).containers.has(root.id) && other.kind === 'm'
          : (carried[j] as Carried).markings.has(root.id)),
    );
    if (inside) return;
    roots.push(root);
    kept.push(carried[i] as Carried);
  });
  return { roots, carried: kept };
}

/** The kind of the copy (decision 5). */
function kindOf(
  p: Project,
  roots: readonly CopyRef[],
  carriedContainers: readonly ProjectContainer[],
): CopyKind {
  const index = projectIndex(p);
  const markings = roots.map((r) =>
    r.kind === 'm' ? (index.markings.get(r.id) as Marking) : null,
  );
  const oneSpace =
    carriedContainers.length === 0 &&
    markings.every((m) => m !== null && !m.floating) &&
    new Set(markings.map((m) => spaceKey(m as Marking))).size === 1;
  if (oneSpace) return 'one-space';
  const pages = new Set(
    roots.map((r, i) => {
      if (r.kind === 'i') return (index.containers.get(r.id) as ProjectContainer).pageId;
      const m = markings[i] as Marking;
      return m.containerId === null ? m.pageId : undefined;
    }),
  );
  return pages.size === 1 && !pages.has(undefined) ? 'canvas' : 'mixed';
}

/**
 * What a selection copies (decision 5): the roots (the copied items without the ones another root carries), what they
 * carry and the kind. A ref that does not exist is `not-found`; with nothing to copy, `invalid-arguments`.
 */
export function copySet(p: Project, refs: readonly CopyRef[]): CopySet {
  if (refs.length === 0) fail('invalid-arguments', 'nothing to copy');
  const { roots, carried } = independentRoots(p, refs);
  const markingIds = new Set(carried.flatMap((c) => [...c.markings]));
  const containerIds = new Set(carried.flatMap((c) => [...c.containers]));
  return {
    kind: kindOf(
      p,
      roots,
      p.containers.filter((c) => containerIds.has(c.id) && !isRoot(roots, c.id)),
    ),
    roots,
    markings: p.markings.filter((m) => markingIds.has(m.id)),
    containers: p.containers.filter((c) => containerIds.has(c.id)),
  };
}

const isRoot = (roots: readonly CopyRef[], containerId: string): boolean =>
  roots.some((r) => r.kind === 'i' && r.id === containerId);

/** The spaces the root markings came from, one record per distinct space. */
function spacesOf(p: Project, roots: readonly CopyRef[]): CopySpace[] {
  const index = projectIndex(p);
  const spaces = new Map<string, CopySpace>();
  for (const r of roots) {
    if (r.kind !== 'm') continue;
    const m = index.markings.get(r.id) as Marking;
    const space: CopySpace = {
      containerId: m.containerId,
      pageId: m.pageId,
      container:
        m.containerId === null ? null : (index.containers.get(m.containerId) ?? null),
    };
    spaces.set(spaceKey(space), space);
  }
  return [...spaces.values()];
}

/** The styles the annotations use, in project order. */
function stylesOf(p: Project, annotations: readonly Annotation[]): Style[] {
  const used = new Set(
    annotations.flatMap((a) => (a.style === undefined ? [] : [a.style])),
  );
  return (p.styles ?? []).filter((s) => used.has(s.id));
}

/**
 * The copy at the moment of Ctrl+C (decision 1): `copySet` plus the annotations of every copied marking, their
 * layers and the space of each root marking, so the paste can convert it after the original is gone.
 */
export function copySnapshot(p: Project, refs: readonly CopyRef[]): CopySnapshot {
  const set = copySet(p, refs);
  const owners = new Set(set.markings.map((m) => m.id));
  const annotations = p.annotations.filter((a) => owners.has(a.markingId));
  const layerIds = new Set(annotations.map((a) => a.layerId));
  const layers = p.layers.filter((l) => layerIds.has(l.id));
  const styles = stylesOf(p, annotations);
  return {
    ...set,
    annotations,
    layers,
    styles,
    spaces: spacesOf(p, set.roots),
    specs: specsUsed(p, annotations, layers, styles),
    iconPacks: iconPacksUsed(p, annotations, styles),
  };
}

/**
 * The copy a duplicate pastes: the marking and its stored subtree only, whatever the marking is (a floating note, a
 * canvas marking that wraps containers: their copies are a paste's, never a duplicate's), as one-space.
 */
export function duplicateSnapshot(p: Project, markingId: string): CopySnapshot {
  const snapshot = copySnapshot(p, [{ kind: 'm', id: markingId }]);
  const own = new Set([markingId, ...descendantsOf(p, markingId).map((m) => m.id)]);
  const annotations = snapshot.annotations.filter((a) => own.has(a.markingId));
  const layerIds = new Set(annotations.map((a) => a.layerId));
  const layers = snapshot.layers.filter((l) => layerIds.has(l.id));
  const used = new Set(
    annotations.flatMap((a) => (a.style === undefined ? [] : [a.style])),
  );
  const styles = snapshot.styles.filter((s) => used.has(s.id));
  return {
    ...snapshot,
    styles,
    kind: 'one-space',
    containers: [],
    markings: snapshot.markings.filter((m) => own.has(m.id)),
    annotations,
    layers,
    specs: specsUsed(p, annotations, layers, styles),
    iconPacks: iconPacksUsed(p, annotations, styles),
  };
}
