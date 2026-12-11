import { layered } from './layeredMap';
import type { Annotation, Marking, ProjectContainer } from './types';

// The index of a project that differs from a recent one by a few items (stage #3560, phase BL2): instead of building the
// maps again (O(project)), the new version reads the recent index through a layer of changes (O(change)). The change is
// found by comparing the item arrays by identity: a version made by an operation shares every untouched item with the
// version it came from. When the arrays differ by more than a handful of items, or in a way the derivation does not
// cover (an item removed, moved, re-parented), the derivation gives up (`null`) and the caller builds the index in full.
// The result is always what the full build gives: `tests/model/projectIndexDerive.test.ts` compares every field.

/** The most items that may differ between two versions for the new one to be derived. */
const DELTA_LIMIT = 64;

/** What differs between two arrays of items: the items replaced at the same position and the items appended. */
export interface Delta<T> {
  readonly changed: readonly (readonly [T, T])[];
  /** The position of each changed pair, and the length of the newer list. */
  readonly changedAt: readonly number[];
  readonly size: number;
  readonly added: readonly T[];
}

const EMPTY_DELTA: Delta<never> = { changed: [], changedAt: [], size: 0, added: [] };

/** `null` when the arrays differ by more than a few items, lose an item or replace one with another id. */
export function diffItems<T extends { readonly id: string }>(
  prev: readonly T[],
  next: readonly T[],
  changedLimit = DELTA_LIMIT,
): Delta<T> | null {
  if (prev === next)
    return next.length === 0 ? EMPTY_DELTA : { ...EMPTY_DELTA, size: next.length };
  if (next.length < prev.length || next.length - prev.length > DELTA_LIMIT) return null;
  const changed: (readonly [T, T])[] = [];
  const changedAt: number[] = [];
  for (let i = 0; i < prev.length; i++) {
    const before = prev[i] as T;
    const after = next[i] as T;
    if (before === after) continue;
    if (before.id !== after.id || changed.length >= changedLimit) return null;
    changed.push([before, after]);
    changedAt.push(i);
  }
  return { changed, changedAt, size: next.length, added: next.slice(prev.length) };
}

/** The indexes of the markings that the project's single pass over `markings` builds. */
export interface MarkingGroup {
  readonly markings: ReadonlyMap<string, Marking>;
  readonly children: ReadonlyMap<string | null, readonly Marking[]>;
  readonly canvasRoots: readonly Marking[];
  readonly anchoredBy: ReadonlyMap<string, readonly Marking[]>;
  readonly anchorOf: ReadonlyMap<string, string>;
  /** The markings of each space (key = `containerId`, `null` = the canvas of every page), in array order. */
  readonly bySpace: ReadonlyMap<string | null, readonly Marking[]>;
}

/** The indexes of the annotations that the project's single pass over `annotations` builds without the tuples. */
export interface AnnotationGroup {
  readonly annotations: ReadonlyMap<string, Annotation>;
  readonly annotationsByMarking: ReadonlyMap<string, readonly Annotation[]>;
}

/** The lists of a map being changed: each key's list is copied the first time it changes and edited in the copy. */
class ListChanges<K, T> {
  readonly changes = new Map<K, T[]>();

  constructor(private readonly base: ReadonlyMap<K, readonly T[]>) {}

  private list(key: K): T[] {
    const own = this.changes.get(key);
    if (own) return own;
    const copy = [...(this.base.get(key) ?? [])];
    this.changes.set(key, copy);
    return copy;
  }

  push(key: K, item: T): void {
    this.list(key).push(item);
  }

  /** Puts `next` where `previous` is; `false` when `previous` is not in the list. */
  replace(key: K, previous: T, next: T): boolean {
    const list = this.list(key);
    const at = list.indexOf(previous);
    if (at < 0) return false;
    list[at] = next;
    return true;
  }

  /** Takes `item` out of the list; `false` when it is not there. */
  remove(key: K, item: T): boolean {
    const list = this.list(key);
    const at = list.indexOf(item);
    if (at < 0) return false;
    list.splice(at, 1);
    return true;
  }

  result(): ReadonlyMap<K, readonly T[]> {
    return layered<K, readonly T[]>(this.base, this.changes);
  }
}

const isCanvasRoot = (m: Marking) => m.containerId === null && m.parentId === null;

const movesBetweenLists = (before: Marking, after: Marking) =>
  before.parentId !== after.parentId ||
  isCanvasRoot(before) !== isCanvasRoot(after) ||
  before.anchor?.to !== after.anchor?.to;

/** The lists of the marking indexes being changed, with the canvas roots copied on first edit. */
class MarkingChanges {
  readonly markings = new Map<string, Marking>();
  readonly anchorOf = new Map<string, string>();
  readonly children: ListChanges<string | null, Marking>;
  readonly anchoredBy: ListChanges<string, Marking>;
  readonly bySpace: ListChanges<string | null, Marking>;
  canvasRoots: readonly Marking[];

  constructor(private readonly prev: MarkingGroup) {
    this.children = new ListChanges(prev.children);
    this.anchoredBy = new ListChanges(prev.anchoredBy);
    this.bySpace = new ListChanges(prev.bySpace);
    this.canvasRoots = prev.canvasRoots;
  }

  /**
   * Puts `after` where `before` is in every list; `false` when the change is not covered. A marking that moved to
   * another parent or space is covered when it is the last one of the array (the one a creation just added and
   * re-parented): it leaves its old lists and goes to the end of the new ones, where the full build puts it.
   */
  replace(before: Marking, after: Marking, last: boolean): boolean {
    if (this.prev.markings.get(before.id) !== before) return false;
    if (before.anchor?.to !== after.anchor?.to) return false;
    // Same position in the array, same space: the marking stays where it is in its space's list.
    if (before.containerId !== after.containerId) return false;
    if (!this.bySpace.replace(before.containerId, before, after)) return false;
    if (!movesBetweenLists(before, after)) return this.replaceInPlace(before, after);
    return last && this.moveToEnd(before, after);
  }

  /** `before` leaves its parent's, anchor's and canvas lists and `after` goes to the end of the new ones. */
  private moveToEnd(before: Marking, after: Marking): boolean {
    this.markings.set(after.id, after);
    if (!this.children.remove(before.parentId, before)) return false;
    this.children.push(after.parentId, after);
    if (before.anchor != null) {
      if (!this.anchoredBy.remove(before.anchor.to, before)) return false;
      this.anchoredBy.push(before.anchor.to, after);
    }
    if (!isCanvasRoot(before)) return this.endCanvasRoots(after);
    const rest = this.canvasRoots.filter((m) => m !== before);
    if (rest.length === this.canvasRoots.length) return false;
    this.canvasRoots = rest;
    return this.endCanvasRoots(after);
  }

  private endCanvasRoots(after: Marking): boolean {
    if (isCanvasRoot(after)) this.canvasRoots = [...this.canvasRoots, after];
    return true;
  }

  private replaceInPlace(before: Marking, after: Marking): boolean {
    this.markings.set(after.id, after);
    if (!this.children.replace(before.parentId, before, after)) return false;
    if (
      before.anchor != null &&
      !this.anchoredBy.replace(before.anchor.to, before, after)
    )
      return false;
    if (!isCanvasRoot(before)) return true;
    const copy = [...this.canvasRoots];
    if (!replaceIn(copy, before, after)) return false;
    this.canvasRoots = copy;
    return true;
  }

  add(m: Marking): void {
    // With repeated ids the first wins, as in `find`.
    if (!this.prev.markings.has(m.id) && !this.markings.has(m.id))
      this.markings.set(m.id, m);
    this.children.push(m.parentId, m);
    this.bySpace.push(m.containerId, m);
    if (isCanvasRoot(m)) this.canvasRoots = [...this.canvasRoots, m];
    if (m.anchor == null) return;
    this.anchoredBy.push(m.anchor.to, m);
    this.anchorOf.set(m.id, m.anchor.to);
  }

  result(): MarkingGroup {
    return {
      markings: layered(this.prev.markings, this.markings),
      children: this.children.result(),
      canvasRoots: this.canvasRoots,
      anchoredBy: this.anchoredBy.result(),
      anchorOf: layered(this.prev.anchorOf, this.anchorOf),
      bySpace: this.bySpace.result(),
    };
  }
}

/** The marking indexes of `next` from those of a recent version, or `null` when the change is not one this covers. */
export function deriveMarkingGroup(
  prev: MarkingGroup,
  delta: Delta<Marking>,
): MarkingGroup | null {
  const changes = new MarkingChanges(prev);
  for (const [k, [before, after]] of delta.changed.entries()) {
    if (!changes.replace(before, after, delta.changedAt[k] === delta.size - 1))
      return null;
  }
  for (const m of delta.added) changes.add(m);
  return changes.result();
}

function replaceIn<T>(list: T[], previous: T, next: T): boolean {
  const at = list.indexOf(previous);
  if (at < 0) return false;
  list[at] = next;
  return true;
}

/** The annotation indexes of `next` from those of a recent version, or `null` when the change is not one this covers. */
export function deriveAnnotationGroup(
  prev: AnnotationGroup,
  delta: Delta<Annotation>,
): AnnotationGroup | null {
  const annotations = new Map<string, Annotation>();
  const byMarking = new ListChanges(prev.annotationsByMarking);
  for (const [before, after] of delta.changed) {
    if (before.markingId !== after.markingId) return null;
    if (prev.annotations.get(before.id) !== before) return null;
    annotations.set(after.id, after);
    if (!byMarking.replace(before.markingId, before, after)) return null;
  }
  for (const a of delta.added) {
    if (!prev.annotations.has(a.id) && !annotations.has(a.id)) annotations.set(a.id, a);
    byMarking.push(a.markingId, a);
  }
  return {
    annotations: layered(prev.annotations, annotations),
    annotationsByMarking: byMarking.result(),
  };
}

/**
 * The page of the markings `next` adds, over the pages of a recent version, when nothing that decides a page changed:
 * the containers and arrows are the same arrays, no marking replaced changes its container or page, and no added
 * marking is the end of an arrow. `null` otherwise.
 */
export function derivePageOf(
  prev: ReadonlyMap<string, string>,
  delta: Delta<Marking>,
  containers: ReadonlyMap<string, ProjectContainer>,
  isArrowEnd: (id: string) => boolean,
): ReadonlyMap<string, string> | null {
  for (const [before, after] of delta.changed) {
    if (before.containerId !== after.containerId || before.pageId !== after.pageId)
      return null;
  }
  const pages = new Map<string, string>();
  for (const m of delta.added) {
    if (isArrowEnd(m.id)) return null;
    const page =
      m.containerId === null ? m.pageId : containers.get(m.containerId)?.pageId;
    if (page !== undefined && page !== null) pages.set(m.id, page);
  }
  return layered(prev, pages);
}
