import { markingsById } from './projectIndex';
import { materializedIds, natureChanges } from './nature';
import type { Marking, Project, ProjectContainer } from './types';

// What an operation touched between `before` and `next`, for the clipped settle (#882, decision 5).
// It compares objects (`!==`), never values: the project is immutable, and what the operation
// did not touch remains the same object. Pure and with no browser API.

export interface SettleDelta {
  /** Indices in `next.markings` of the markings that are new or have a different object. */
  readonly changed: readonly number[];
  /** Markings of `before` that were deleted or replaced by another object. */
  readonly old: readonly Marking[];
  /**
   * Spaces (`null` = the canvas) to settle in full: that of every container that is new, deleted
   * or replaced, and the canvas; the space whose relative order of markings changed; the canvas
   * if one of its markings changed.
   */
  readonly full: ReadonlySet<string | null>;
  /**
   * The markings that did not change are in the same positions as before (the operation only
   * swapped objects or appended at the end): the index positions of `before` hold for `next`.
   */
  readonly stable: boolean;
  /** Ids that were materialized in `before` (a changed marking's old rectangle counts by that nature). */
  readonly wasMaterialized: ReadonlySet<string>;
}

interface MarkingDelta {
  readonly changed: number[];
  readonly old: Marking[];
  readonly reordered: Set<string | null>;
  stable: boolean;
}

/**
 * Compares `before` and `next`. `null` when clipping does not pay off (more than half of the
 * markings changed, or the project has repeated ids): the whole project is settled.
 *
 * It reads only the `markings` and `containers` arrays of both projects (and what hangs off them),
 * never the other top-level fields (annotations, arrows, layers, pages, perspectives, arrivals,
 * specializations). `reusableDelta` (`hierarchySettle.ts`) relies on it: a settle that kept
 * `next`'s `markings` and `containers` arrays gives the same delta for the settled project, so the
 * first delta is reused. Reading another field here breaks that reuse.
 */
export function settleDelta(before: Project, next: Project): SettleDelta | null {
  const markings = markingDelta(before.markings, next.markings);
  if (markings === null) return null;
  // A marking whose annotations changed its nature is touched even though the object is the same
  // (stored structure, #3087): who contains it and whom it contains is read again.
  if (!addNatureChanges(before, next, markings)) return null;
  const full = new Set<string | null>(markings.reordered);
  addContainerSpaces(before.containers, next.containers, full);
  const touched = [...markings.old, ...markings.changed.map((i) => next.markings[i])];
  if (touched.some((m) => m?.containerId === null)) full.add(null);
  return {
    changed: markings.changed,
    old: markings.old,
    full,
    stable: markings.stable,
    wasMaterialized: materializedIds(before),
  };
}

function markingDelta(
  was: readonly Marking[],
  now: readonly Marking[],
): MarkingDelta | null {
  const delta: MarkingDelta = {
    changed: [],
    old: [],
    reordered: new Set(),
    stable: true,
  };
  if (was === now) return delta;
  // Same markings in the same order (the operation only swapped objects): compare position by
  // position.
  if (was.length === now.length && sameOrder(was, now)) {
    for (let i = 0; i < now.length; i++) {
      if (was[i] === now[i]) continue;
      delta.changed.push(i);
      delta.old.push(was[i] as Marking);
    }
  } else if (!diffMiddle(was, now, delta)) {
    return null;
  }
  return delta.changed.length + delta.old.length > now.length / 2 ? null : delta;
}

/**
 * Adds to `delta` the markings of `next` whose nature differs from `before`'s and whose object did not
 * change (the changed ones are already there). `false` when there are too many (the whole project is
 * settled), like the half rule of `markingDelta`.
 */
function addNatureChanges(before: Project, next: Project, delta: MarkingDelta): boolean {
  const flipped = natureChanges(before, next);
  if (flipped.size === 0) return true;
  const known = new Set(delta.changed);
  const unique = markingsById(before) !== null && markingsById(next) !== null;
  const was = unique
    ? markingsById(before)
    : new Map(before.markings.map((m) => [m.id, m]));
  const visit = (m: Marking, i: number) => {
    if (!flipped.has(m.id) || known.has(i)) return;
    delta.changed.push(i);
    const old = was?.get(m.id);
    if (old !== undefined && old === m) delta.old.push(old);
  };
  if (unique) visitFlipped(next.markings, flipped, visit);
  else next.markings.forEach(visit);
  delta.changed.sort((a, b) => a - b);
  return delta.changed.length + delta.old.length <= next.markings.length / 2;
}

/**
 * Calls `visit` for the markings of `list` whose id is in `flipped`, from the end (a marking whose nature just changed
 * is usually a recent one) and stopping once every id was seen: the ids of `list` are unique.
 */
function visitFlipped(
  list: readonly Marking[],
  flipped: ReadonlySet<string>,
  visit: (m: Marking, i: number) => void,
): void {
  let left = flipped.size;
  for (let i = list.length - 1; i >= 0 && left > 0; i--) {
    const m = list[i] as Marking;
    if (!flipped.has(m.id)) continue;
    left--;
    visit(m, i);
  }
}

function sameOrder(was: readonly Marking[], now: readonly Marking[]): boolean {
  for (let i = 0; i < now.length; i++) {
    if ((was[i] as Marking).id !== (now[i] as Marking).id) return false;
  }
  return true;
}

/**
 * Created, deleted or reordered: drops the prefix and suffix of identical objects and compares
 * only the middle. `false` if the middle exceeds half or there is a repeated id (when in doubt,
 * the whole project).
 */
function diffMiddle(
  was: readonly Marking[],
  now: readonly Marking[],
  delta: MarkingDelta,
): boolean {
  let start = 0;
  const shortest = Math.min(was.length, now.length);
  while (start < shortest && was[start] === now[start]) start++;
  let endWas = was.length;
  let endNow = now.length;
  while (endWas > start && endNow > start && was[endWas - 1] === now[endNow - 1]) {
    endWas--;
    endNow--;
  }
  // Only appended at the end: what already existed stays in the same position.
  delta.stable = start === was.length;
  const middleWas = was.slice(start, endWas);
  const middleNow = now.slice(start, endNow);
  if (middleWas.length + middleNow.length > now.length) return false;
  const byId = new Map(middleWas.map((m) => [m.id, m]));
  if (byId.size !== middleWas.length) return false;
  const unchanged = collectChanges(byId, middleNow, start, delta);
  if (unchanged === null) return false;
  delta.old.push(...byId.values());
  addReordered(middleWas, middleNow, unchanged, delta.reordered);
  return true;
}

/**
 * Records the new or replaced markings of the middle (and removes from `byId` those that remain,
 * leaving only the deleted and the replaced). Returns the ids that keep the same object, or
 * `null` on a repeated id.
 */
function collectChanges(
  byId: Map<string, Marking>,
  middleNow: readonly Marking[],
  offset: number,
  delta: MarkingDelta,
): Set<string> | null {
  const unchanged = new Set<string>();
  const seen = new Set<string>();
  for (let j = 0; j < middleNow.length; j++) {
    const m = middleNow[j] as Marking;
    if (seen.has(m.id)) return null;
    seen.add(m.id);
    const old = byId.get(m.id);
    if (old === m) {
      unchanged.add(m.id);
      byId.delete(m.id);
      continue;
    }
    delta.changed.push(offset + j);
    // The replaced one stays in `byId` until the end: it goes into `old` with the deleted ones.
  }
  return unchanged;
}

/** Adds the spaces where the sequence of unchanged ids, in the middle, differs from before. */
function addReordered(
  was: readonly Marking[],
  now: readonly Marking[],
  unchanged: ReadonlySet<string>,
  spaces: Set<string | null>,
): void {
  const sequences = (list: readonly Marking[]) => {
    const bySpace = new Map<string | null, string[]>();
    for (const m of list) {
      if (!unchanged.has(m.id)) continue;
      const ids = bySpace.get(m.containerId);
      if (ids) ids.push(m.id);
      else bySpace.set(m.containerId, [m.id]);
    }
    return bySpace;
  };
  const after = sequences(now);
  for (const [space, ids] of sequences(was)) {
    if (after.get(space)?.join('\u0000') !== ids.join('\u0000')) spaces.add(space);
  }
}

/** Adds the space of each new, deleted or replaced container, and the canvas (where their parents live). */
function addContainerSpaces(
  was: readonly ProjectContainer[],
  now: readonly ProjectContainer[],
  spaces: Set<string | null>,
): void {
  if (was === now) return;
  const byId = new Map(was.map((c) => [c.id, c]));
  const touch = (c: ProjectContainer) => {
    spaces.add(c.id);
    spaces.add(null);
  };
  for (const c of now) {
    if (byId.get(c.id) !== c) touch(c);
    byId.delete(c.id);
  }
  for (const c of byId.values()) touch(c);
  // Same containers in another order: the container of a canvas rectangle may change.
  if (
    was.length === now.length &&
    now.some((c, i) => (was[i] as ProjectContainer).id !== c.id)
  ) {
    spaces.add(null);
  }
}
