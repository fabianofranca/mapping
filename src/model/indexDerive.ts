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
  readonly added: readonly T[];
}

const EMPTY_DELTA: Delta<never> = { changed: [], added: [] };

/** `null` when the arrays differ by more than a few items, lose an item or replace one with another id. */
export function diffItems<T extends { readonly id: string }>(
  prev: readonly T[],
  next: readonly T[],
): Delta<T> | null {
  if (prev === next) return EMPTY_DELTA;
  if (next.length < prev.length || next.length - prev.length > DELTA_LIMIT) return null;
  const changed: (readonly [T, T])[] = [];
  for (let i = 0; i < prev.length; i++) {
    const before = prev[i] as T;
    const after = next[i] as T;
    if (before === after) continue;
    if (before.id !== after.id || changed.length >= DELTA_LIMIT) return null;
    changed.push([before, after]);
  }
  return { changed, added: next.slice(prev.length) };
}

/** The indexes of the markings that the project's single pass over `markings` builds. */
export interface MarkingGroup {
  readonly markings: ReadonlyMap<string, Marking>;
  readonly children: ReadonlyMap<string | null, readonly Marking[]>;
  readonly canvasRoots: readonly Marking[];
  readonly anchoredBy: ReadonlyMap<string, readonly Marking[]>;
  readonly anchorOf: ReadonlyMap<string, string>;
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

  result(): ReadonlyMap<K, readonly T[]> {
    return layered<K, readonly T[]>(this.base, this.changes);
  }
}

const isCanvasRoot = (m: Marking) => m.containerId === null && m.parentId === null;

/** The marking indexes of `next` from those of a recent version, or `null` when the change is not one this covers. */
export function deriveMarkingGroup(
  prev: MarkingGroup,
  delta: Delta<Marking>,
): MarkingGroup | null {
  const markings = new Map<string, Marking>();
  const anchorOf = new Map<string, string>();
  const children = new ListChanges(prev.children);
  const anchoredBy = new ListChanges(prev.anchoredBy);
  let canvasRoots = prev.canvasRoots;
  const editCanvasRoots = (edit: (list: Marking[]) => boolean): boolean => {
    const copy = [...canvasRoots];
    if (!edit(copy)) return false;
    canvasRoots = copy;
    return true;
  };
  for (const [before, after] of delta.changed) {
    // Same place in every list: only a replaced item; a marking that moved between lists is built in full.
    const sameTarget = before.anchor?.to === after.anchor?.to;
    if (
      before.parentId !== after.parentId ||
      isCanvasRoot(before) !== isCanvasRoot(after)
    )
      return null;
    if (!sameTarget || prev.markings.get(before.id) !== before) return null;
    markings.set(after.id, after);
    if (!children.replace(before.parentId, before, after)) return null;
    if (before.anchor != null && !anchoredBy.replace(before.anchor.to, before, after))
      return null;
    if (isCanvasRoot(before) && !editCanvasRoots((l) => replaceIn(l, before, after)))
      return null;
  }
  for (const m of delta.added) {
    // With repeated ids the first wins, as in `find`.
    if (!prev.markings.has(m.id) && !markings.has(m.id)) markings.set(m.id, m);
    children.push(m.parentId, m);
    if (isCanvasRoot(m)) editCanvasRoots((l) => l.push(m) > 0);
    if (m.anchor != null) {
      anchoredBy.push(m.anchor.to, m);
      anchorOf.set(m.id, m.anchor.to);
    }
  }
  return {
    markings: layered(prev.markings, markings),
    children: children.result(),
    canvasRoots,
    anchoredBy: anchoredBy.result(),
    anchorOf: layered(prev.anchorOf, anchorOf),
  };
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
