import { diffItems, type Delta } from './indexDerive';
import { layered } from './layeredMap';
import { grownBy } from './nature';
import {
  buildStructure,
  storedStructure,
  validEdge,
  type Structure,
} from './settleStructure';
import type { Marking, ProjectSpecialization } from './types';

// The stored structure of a version that differs from a recent one by a few markings (stage #3596, CS1, decision 6): the
// settle of every operation reads the stored parents of the materialized markings, and reading them all costs the
// project (10,000 materialized markings: 84% of a plain creation). A version that replaces and appends a few markings
// of a recent one derives its structure from that one instead, as `indexDerive.ts` derives the index: it reads again
// the materialized markings that changed and those whose stored parent changed, and reuses the rest. The result is
// what `storedStructure` gives (`tests/model/settleStructureDerive.test.ts`); a change the derivation does not cover
// (a removal, a reorder, a materialized set that lost a marking, a stored parent that stops being valid, a cycle) builds
// in full. A set that only grew (stage #4157, CM2, decision 6: the markings of new component annotations, recorded by
// `grownBy`) is covered: the markings it added are read again, and the derived entry carries the new set.

/** The most markings that may differ between two versions for the new one to be derived (as the index's). */
const CHANGE_LIMIT = 64;
/** How many recent versions are kept (as the index's ring). */
const RECENT = 8;

const NO_IDS: ReadonlySet<string> = new Set();

/** What the derivation keeps of a version: its structure and the stored-parent groups the next derivation reads. */
interface Entry {
  readonly list: readonly Marking[];
  readonly materialized: ReadonlySet<string>;
  readonly specs: readonly ProjectSpecialization[];
  readonly structure: Structure;
  /** A cycle among the stored parents: no version derives from it (its followers leave out the cyclic markings). */
  readonly cyclic: boolean;
  /**
   * The ids of the list, shared by the versions derived from one another (it only grows: a version adds its appended
   * ids). An id found in it may belong to a sibling version, so it only means "possibly in the list"; an id absent
   * from it is not in the list. `null` until the first derivation from this entry reads it (one pass over the list).
   */
  ids: Set<string> | null;
  /**
   * Stored parent id → ids of the materialized markings (not floating) that name it, valid or not. `null` until the
   * first derivation from this entry reads it (one pass over the list); a derived entry carries it layered.
   */
  byParent: ReadonlyMap<string, readonly string[]> | null;
}

// Strong references on purpose, bounded: a `WeakRef` keeps its target alive until the end of the current job, and a batch
// runs as one job of microtasks, so every intermediate version would stay alive until the batch ends (`nature.ts`).
let recent: Entry[] = [];

/** Empties the ring of recent structures (`releaseRecentProjects`). */
export function clearRecentStructures(): void {
  recent = [];
}

/** Is `m` a materialized marking that has a stored parent to read (the members `storedStructure` reads)? */
const isMember = (m: Marking, materialized: ReadonlySet<string>): boolean =>
  m.parentId !== null && !m.floating && materialized.has(m.id);

/**
 * `storedStructure(list, materialized, byId)`, derived from a recent version when the change is a few replaced and
 * appended markings. `byIdOf` gives the markings by id (`null` when an id repeats), read only when the structure is
 * built in full or a materialized marking has to be read again: a plain creation does not read it. Only a project
 * with unique ids and materialized markings is derived; the others build as `storedStructure` does. `specs` keys the
 * entry with the materialized set, as the set is read from them.
 */
export function derivedStructure(
  list: readonly Marking[],
  materialized: ReadonlySet<string>,
  specs: readonly ProjectSpecialization[],
  byIdOf: () => ReadonlyMap<string, Marking> | null,
): Structure {
  if (materialized.size === 0) return storedStructure(list, materialized, null);
  const same = recent.find(
    (e) => e.list === list && e.materialized === materialized && e.specs === specs,
  );
  if (same !== undefined) return same.structure;
  const entry =
    deriveFromRecent(list, materialized, specs, byIdOf) ??
    builtEntry(list, materialized, specs, byIdOf());
  if (entry === null) return storedStructure(list, materialized, null);
  recent = [entry, ...recent].slice(0, RECENT);
  return entry.structure;
}

/** The entry built in full; `null` when an id repeats (`byId` is `null`): such a project is never derived. */
function builtEntry(
  list: readonly Marking[],
  materialized: ReadonlySet<string>,
  specs: readonly ProjectSpecialization[],
  byId: ReadonlyMap<string, Marking> | null,
): Entry | null {
  if (byId === null) return null;
  const { structure, cyclic } = buildStructure(list, materialized, byId);
  return { list, materialized, specs, structure, cyclic, ids: null, byParent: null };
}

function deriveFromRecent(
  list: readonly Marking[],
  materialized: ReadonlySet<string>,
  specs: readonly ProjectSpecialization[],
  byIdOf: () => ReadonlyMap<string, Marking> | null,
): Entry | null {
  for (const base of recent) {
    if (base.specs !== specs || base.cyclic) continue;
    // The same set, or one that only grew from the base's: the markings it added are read again with the delta.
    const grown =
      base.materialized === materialized
        ? NO_IDS
        : grownBy(base.materialized, materialized);
    if (grown === null) continue;
    const delta = diffItems(base.list, list, CHANGE_LIMIT);
    if (delta === null) continue;
    const entry = derive(base, { list, materialized, grown }, byIdOf, delta);
    if (entry !== null) return entry;
  }
  return null;
}

/** The version being derived: its list, its materialized set, and the ids that set added to the base's. */
interface Next {
  readonly list: readonly Marking[];
  readonly materialized: ReadonlySet<string>;
  readonly grown: ReadonlySet<string>;
}

/** The entry of the next version from `base` and the markings that differ, or `null` when the change is not one this covers. */
function derive(
  base: Entry,
  next: Next,
  byIdOf: () => ReadonlyMap<string, Marking> | null,
  delta: Delta<Marking>,
): Entry | null {
  const { list, materialized, grown } = next;
  // An appended id that may already be in the list makes `byId` null in the full build: leave it to that.
  const ids = (base.ids ??= new Set(base.list.map((m) => m.id)));
  if (delta.added.some((m) => ids.has(m.id))) return null;
  const byParent = (base.byParent ??= membersByParent(base.list, base.materialized));
  const affected = affectedIds(delta, byParent, base.list.length, grown);
  const found: Found = { followerChanges: new Map(), invalidAdded: new Map() };
  const read = new Reader(list, byIdOf);
  if (!reread(materialized, base, read, affected, found)) return null;
  const structure = structureAfter(base, affected, found);
  if (structure === null) return null;
  const members = grownMembers(next, delta, read);
  if (members === null) return null;
  for (const m of delta.added) ids.add(m.id);
  return {
    list,
    materialized,
    specs: base.specs,
    structure,
    cyclic: false,
    ids,
    byParent: parentGroupsAfter(
      byParent,
      delta,
      [base.materialized, materialized],
      members,
    ),
  };
}

/** The base's structure with what was read again applied; `null` when a new edge closes a cycle. */
function structureAfter(
  base: Entry,
  affected: ReadonlyMap<string, number>,
  found: Found,
): Structure | null {
  const { followerChanges } = found;
  if (followerChanges.size > 0 && closesCycle(base.structure.followers, followerChanges))
    return null;
  const followers = layered(base.structure.followers, followerChanges);
  const invalid = invalidAfter(base, affected, found.invalidAdded);
  return followers === base.structure.followers && invalid === base.structure.invalid
    ? base.structure
    : { followers, invalid };
}

/** The markings of `list` that are materialized and name a stored parent, grouped by that parent. */
function membersByParent(
  list: readonly Marking[],
  materialized: ReadonlySet<string>,
): ReadonlyMap<string, readonly string[]> {
  const out = new Map<string, string[]>();
  for (const m of list) {
    if (!isMember(m, materialized)) continue;
    const group = out.get(m.parentId as string);
    if (group === undefined) out.set(m.parentId as string, [m.id]);
    else group.push(m.id);
  }
  return out;
}

/**
 * The ids whose stored structure may have changed: the markings that were replaced or appended, and the materialized
 * markings that name one of them as stored parent (a parent that moved, became floating, or appeared), and the ids the
 * materialized set gained (`grown`). The value is the marking's position in the new list when the delta knows it, else -1.
 */
function affectedIds(
  delta: Delta<Marking>,
  byParent: ReadonlyMap<string, readonly string[]>,
  appendedFrom: number,
  grown: ReadonlySet<string>,
): Map<string, number> {
  const out = new Map<string, number>();
  delta.changed.forEach(([, after], k) =>
    out.set(after.id, delta.changedAt[k] as number),
  );
  delta.added.forEach((m, j) => out.set(m.id, appendedFrom + j));
  for (const id of grown) if (!out.has(id)) out.set(id, -1);
  for (const id of [...out.keys()]) {
    for (const child of byParent.get(id) ?? []) if (!out.has(child)) out.set(child, -1);
  }
  return out;
}

/**
 * The stored parent `m` has in the structure: its id when valid, `null` when it has none to read (no stored parent, or
 * floating), `undefined` when the stored parent is invalid.
 */
function storedParentOf(
  m: Marking,
  byId: ReadonlyMap<string, Marking>,
): string | null | undefined {
  if (m.parentId === null || m.floating) return null;
  return validEdge(m, byId.get(m.parentId)) ? m.parentId : undefined;
}

/** The markings by id, asked for the first time a materialized marking is read again. */
class Reader {
  private byId: ReadonlyMap<string, Marking> | null | undefined;

  constructor(
    readonly list: readonly Marking[],
    private readonly byIdOf: () => ReadonlyMap<string, Marking> | null,
  ) {}

  private positions: Map<Marking, number> | undefined;

  /** The markings by id; `null` when an id repeats. */
  markings(): ReadonlyMap<string, Marking> | null {
    if (this.byId === undefined) this.byId = this.byIdOf();
    return this.byId;
  }

  /** The position of `m` in the list: one pass over the list the first time, not a scan per marking. */
  positionOf(m: Marking): number {
    if (this.positions === undefined) {
      this.positions = new Map(this.list.map((item, at) => [item, at]));
    }
    return this.positions.get(m) ?? -1;
  }
}

/** What reading again the affected markings found, to apply to the base's structure. */
interface Found {
  /** Follower edges that are new or changed (child → parent). */
  readonly followerChanges: Map<string, string>;
  /** The positions of the markings found invalid, by id. */
  readonly invalidAdded: Map<string, number>;
}

/**
 * Reads again the affected materialized markings: a changed follower edge goes in `found.followerChanges`, a marking
 * that is now invalid in `found.invalidAdded` (with its position). `false` when a valid edge disappears: the layered map
 * cannot drop one.
 */
function reread(
  materialized: ReadonlySet<string>,
  base: Entry,
  read: Reader,
  affected: ReadonlyMap<string, number>,
  found: Found,
): boolean {
  for (const [id, at] of affected) {
    if (!materialized.has(id)) continue;
    const byId = read.markings();
    if (byId === null) return false;
    const m = byId.get(id);
    if (m !== undefined && !readOne(base, read, byId, m, at, found)) return false;
  }
  return true;
}

/** Reads again one materialized marking; `false` when its valid edge disappears. */
function readOne(
  base: Entry,
  read: Reader,
  byId: ReadonlyMap<string, Marking>,
  m: Marking,
  at: number,
  found: Found,
): boolean {
  const parent = storedParentOf(m, byId);
  const was = base.structure.followers.get(m.id);
  if (typeof parent === 'string') {
    if (was !== parent) found.followerChanges.set(m.id, parent);
  } else if (was !== undefined) {
    return false;
  } else if (parent === undefined) {
    found.invalidAdded.set(m.id, at >= 0 ? at : read.positionOf(m));
  }
  return true;
}

/** Does one of the new edges close a cycle (the base has none, so a cycle runs through a changed edge)? */
function closesCycle(
  followers: ReadonlyMap<string, string>,
  changes: ReadonlyMap<string, string>,
): boolean {
  const limit = followers.size + changes.size + 1;
  for (const start of changes.keys()) {
    let at = changes.get(start);
    for (let steps = 0; at !== undefined; steps++) {
      if (at === start || steps > limit) return true;
      at = changes.get(at) ?? followers.get(at);
    }
  }
  return false;
}

/** The positions of the invalid markings: the base's, less the affected ones, plus the ones found invalid now. */
function invalidAfter(
  base: Entry,
  affected: ReadonlyMap<string, number>,
  added: ReadonlyMap<string, number>,
): readonly number[] {
  const before = base.structure.invalid;
  const kept = before.filter((at) => !affected.has((base.list[at] as Marking).id));
  if (kept.length === before.length && added.size === 0) return before;
  return [...kept, ...added.values()].sort((a, b) => a - b);
}

/**
 * The newly materialized members that the delta does not carry: the markings the set gained (`next.grown`) that are
 * neither replaced nor appended, so no walk of the delta sees them.
 */
function grownMembers(
  next: Next,
  delta: Delta<Marking>,
  read: Reader,
): readonly Marking[] | null {
  if (next.grown.size === 0) return [];
  const byId = read.markings();
  if (byId === null) return null;
  const touched = new Set<string>();
  for (const [, after] of delta.changed) touched.add(after.id);
  for (const m of delta.added) touched.add(m.id);
  const out: Marking[] = [];
  for (const id of next.grown) {
    const m = byId.get(id);
    if (m !== undefined && !touched.has(id) && isMember(m, next.materialized))
      out.push(m);
  }
  return out;
}

/**
 * The stored-parent groups after the delta: the lists of a parent that gained or lost a member are copied. A marking
 * was a member under the base's set (`sets[0]`) and is one under the next version's (`sets[1]`); `extra` are the
 * members the set added, which the delta does not carry.
 */
function parentGroupsAfter(
  groups: ReadonlyMap<string, readonly string[]>,
  delta: Delta<Marking>,
  sets: readonly [ReadonlySet<string>, ReadonlySet<string>],
  extra: readonly Marking[],
): ReadonlyMap<string, readonly string[]> {
  const [wasSet, nowSet] = sets;
  const changes = new Map<string, string[]>();
  const copyOf = (parentId: string): string[] => {
    const own = changes.get(parentId);
    if (own !== undefined) return own;
    const copy = [...(groups.get(parentId) ?? [])];
    changes.set(parentId, copy);
    return copy;
  };
  for (const [before, after] of delta.changed) {
    const was = isMember(before, wasSet);
    const now = isMember(after, nowSet);
    if (was && now && before.parentId === after.parentId) continue;
    if (was) {
      const group = copyOf(before.parentId as string);
      const at = group.indexOf(before.id);
      if (at >= 0) group.splice(at, 1);
    }
    if (now) copyOf(after.parentId as string).push(after.id);
  }
  for (const m of [...delta.added, ...extra]) {
    if (isMember(m, nowSet)) copyOf(m.parentId as string).push(m.id);
  }
  return layered(groups, changes);
}
