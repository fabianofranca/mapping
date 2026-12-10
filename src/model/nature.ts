import { diffItems } from './indexDerive';
import { layeredSet } from './layeredSet';
import type { Annotation, Project, ProjectSpecialization } from './types';

// The nature of a marking (stage #3087, decision 1): a marking whose own annotation has a type that
// declares `component` is **materialized**; every other one is an **observation** marking. Only the
// applied specialization decides: no component catalog, no files, so the pure settle can read it.
// Floating and decorative are flags on top of the nature. Pure.

export type Nature = 'materialized' | 'observation';

const NO_IDS: ReadonlySet<string> = new Set();

/** Keys (`specId`, `typeId`) of the types that declare a component, per applied specializations. */
const typeSets = new WeakMap<readonly ProjectSpecialization[], ReadonlySet<string>>();

/** Materialized ids, per annotation list and the specializations it was read with. */
const idSets = new WeakMap<
  readonly Annotation[],
  { readonly specs: readonly ProjectSpecialization[]; readonly ids: ReadonlySet<string> }
>();

const keyOf = (specId: string, typeId: string): string => `${specId}\u0000${typeId}`;

/** The component types of the applied specializations (the first type of an id wins, as in the index). */
function componentTypes(specs: readonly ProjectSpecialization[]): ReadonlySet<string> {
  const cached = typeSets.get(specs);
  if (cached) return cached;
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const s of specs) {
    if (!s.spec) continue;
    for (const layer of s.spec.layers) {
      for (const type of layer.annotationTypes) {
        const key = keyOf(s.id, type.id);
        if (seen.has(key)) continue;
        seen.add(key);
        if (type.component !== undefined) out.add(key);
      }
    }
  }
  typeSets.set(specs, out);
  return out;
}

/** The last annotation lists whose materialized ids were computed: a list that adds a few annotations derives from one. */
const RECENT_LISTS = 4;
// Strong references on purpose: a `WeakRef` keeps its target alive until the end of the current job, and a batch runs
// as one job of microtasks, so every intermediate version would stay alive until the batch ends.
let recentLists: (readonly Annotation[])[] = [];

/** A materialized set that grew into another one by a pure addition (stage #4157, CM2, decision 4). */
interface Growth {
  readonly from: ReadonlySet<string>;
  readonly to: ReadonlySet<string>;
  /** The ids `to` has and `from` has not: the whole difference, as nothing left the set. */
  readonly added: ReadonlySet<string>;
}

/**
 * The last growths: a set copied to add the markings of new component annotations records the pair here, so the readers
 * of the set (the nature changes, the stored structure) read what was added instead of walking both sets. An entry
 * references its two sets and nothing older, so no chain of sets stays alive. Strong references, as `recentLists`.
 */
const GROWTH_RING = 4;
let growths: Growth[] = [];

/** Empties the rings of recent annotation lists and of growths (`releaseRecentProjects`). */
export function clearRecentNature(): void {
  recentLists = [];
  growths = [];
}

/**
 * The ids that `to` has and `from` has not, when `to` was made from `from` by adding markings and nothing else, in one
 * growth or in a chain of the ring's growths (a version read after skipping some of the versions in between); `null`
 * when the ring holds no such chain (a set read in full, any removal, a chain too old). The result is read-only.
 */
export function grownBy(
  from: ReadonlySet<string>,
  to: ReadonlySet<string>,
): ReadonlySet<string> | null {
  if (from === to) return null;
  let added: ReadonlySet<string> | null = null;
  let at = to;
  for (let steps = 0; steps < GROWTH_RING; steps++) {
    const step = growths.find((g) => g.to === at);
    if (step === undefined) return null;
    added = added === null ? step.added : new Set([...step.added, ...added]);
    if (step.from === from) return added;
    at = step.from;
  }
  return null;
}

const isComponentAnnotation = (a: Annotation, types: ReadonlySet<string>): boolean =>
  a.type !== null && a.values !== null && types.has(keyOf(a.type.specId, a.type.typeId));

/**
 * The ids of `annotations` from those of a recent list that differs only by replaced annotations (none changes whether
 * it is a component annotation or its marking) and appended ones: the same set when no appended annotation makes a
 * marking materialized, else a layered set with those markings (recorded as a growth). `null` for any other change (the caller reads them all).
 */
function deriveMaterialized(
  base: readonly Annotation[],
  ids: ReadonlySet<string>,
  annotations: readonly Annotation[],
  types: ReadonlySet<string>,
): ReadonlySet<string> | null {
  const delta = diffItems(base, annotations, Infinity);
  if (delta === null) return null;
  for (const [before, after] of delta.changed) {
    if (before.markingId !== after.markingId) return null;
    if (isComponentAnnotation(before, types) !== isComponentAnnotation(after, types))
      return null;
  }
  const added = new Set<string>();
  for (const a of delta.added) {
    if (isComponentAnnotation(a, types) && !ids.has(a.markingId)) added.add(a.markingId);
  }
  if (added.size === 0) return ids;
  const out = layeredSet(ids, added);
  growths = [{ from: ids, to: out, added }, ...growths].slice(0, GROWTH_RING);
  return out;
}

/**
 * The ids of the materialized markings: an own, typed annotation whose type declares a component.
 * Memoized by the annotation list and the specializations, so every project that shares both (a
 * geometry operation, a settle) shares the answer, and the clipped settle recomputes it only after an
 * operation that touched an annotation or a specialization. A list that adds a few annotations to a recent one
 * derives its answer from that one (stage #3560, phase BL2). Never changes while `ids` is read.
 */
export function materializedIds(p: Project): ReadonlySet<string> {
  const hit = idSets.get(p.annotations);
  if (hit && hit.specs === p.specializations) return hit.ids;
  const types = componentTypes(p.specializations);
  const ids = derivedIds(p, types) ?? readIds(p.annotations, types);
  idSets.set(p.annotations, { specs: p.specializations, ids });
  recentLists = [p.annotations, ...recentLists].slice(0, RECENT_LISTS);
  return ids;
}

function derivedIds(p: Project, types: ReadonlySet<string>): ReadonlySet<string> | null {
  for (const base of recentLists) {
    const entry = idSets.get(base);
    if (entry === undefined || entry.specs !== p.specializations) continue;
    const ids = deriveMaterialized(base, entry.ids, p.annotations, types);
    if (ids !== null) return ids;
  }
  return null;
}

function readIds(
  annotations: readonly Annotation[],
  types: ReadonlySet<string>,
): ReadonlySet<string> {
  if (types.size === 0) return NO_IDS;
  let ids: Set<string> | null = null;
  for (const a of annotations) {
    if (isComponentAnnotation(a, types)) (ids ??= new Set()).add(a.markingId);
  }
  return ids ?? NO_IDS;
}

/** The nature of the marking; an id that is not a marking is an observation one. */
export function natureOf(p: Project, markingId: string): Nature {
  return materializedIds(p).has(markingId) ? 'materialized' : 'observation';
}

/**
 * The ids whose nature differs between `before` and `next` (delta form for the clipped settle): empty
 * for an operation that touched neither the annotations nor the specializations, which costs nothing. A set that
 * only grew from the other (`grownBy`) gives what it added, without walking either set (stage #4157, CM2). The result
 * may be shared (as the empty one is): read it, never change it.
 */
export function natureChanges(before: Project, next: Project): ReadonlySet<string> {
  if (
    before.annotations === next.annotations &&
    before.specializations === next.specializations
  ) {
    return NO_IDS;
  }
  const was = materializedIds(before);
  const now = materializedIds(next);
  if (was === now || (was.size === 0 && now.size === 0)) return NO_IDS;
  return grownBy(was, now) ?? differenceOf(was, now);
}

/** The ids in one set and not in the other, read by walking both. */
function differenceOf(was: ReadonlySet<string>, now: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const id of was) if (!now.has(id)) out.add(id);
  for (const id of now) if (!was.has(id)) out.add(id);
  return out;
}
