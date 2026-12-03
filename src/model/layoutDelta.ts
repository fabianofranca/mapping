import type { ComponentCatalog } from './componentCatalog';
import { diffItems } from './indexDerive';
import { materializedIds } from './nature';
import { treeRootOf } from './materializedTrees';
import { projectIndex } from './projectIndex';
import { specLayoutChanges } from './specLayoutChanges';
import type { Marking, Project, ProjectSpecialization } from './types';

// The materialized trees whose inputs changed between `before` and `after` (stage #3136, decision 9), by identity of
// the markings, annotations, specializations and containers, like `settleDelta.ts`: it never compares values. The
// inputs of a tree are each member's own component annotation (type and values), its stored parent, slot and
// order among siblings, its marking (the root's position decides the room of decisions 13 and 14, a child's
// offset the `none` slot keeps), the specialization (the component file and its library version), the container's
// size and density, the box of the root's observation parent, the box of each member's anchor target and the
// project's direction and drawing mode. Pure and with no browser API.
//
// The specialization inputs of a tree (stage #3883, decision 10), when the two catalogs are given: the component file
// of each type the tree uses and, through the `component` nodes it draws, of the types those draw; the annotation
// types themselves (their fields, defaults and name); and the library-wide inputs, which every tree of the library
// reads: its `tokens`, `fonts`, `icons` (and the icon set text), `containerClasses`, `format`, `formatVersion` and
// `id`. Its `version`, name, description, platforms, origins and the like are not inputs, so a new version of a
// library lays out only the trees of what it changed. `specLayoutChanges.ts` has the rule, key by key. With no
// catalogs every tree of a changed library is laid out. A library's change never touches another library's trees:
// the tokens or fonts another library names through `$tokenNamed` are #3888. Both catalogs are taken as loaded with the
// same host fonts and mode, and a catalog entry of another version than its specialization counts as a whole-library change.

/** The catalog the project `before` was laid out with and the one `after` is laid out with. */
export interface LayoutCatalogs {
  readonly before: ComponentCatalog;
  readonly after: ComponentCatalog;
}

/**
 * The ids that must be laid out again, as the roots of their trees; empty when no tree has a changed input. With
 * `catalogs`, a changed specialization touches only what `specLayoutChanges` names for it; without them, every
 * annotation of the library.
 */
export function layoutDelta(
  before: Project,
  after: Project,
  catalogs?: LayoutCatalogs,
): ReadonlySet<string> {
  const roots = new Set<string>();
  if (before === after || materializedIds(after).size === 0) return roots;
  const touched = new Set<string>();
  touchProjectSettings(before, after, touched);
  touchContainers(before, after, touched);
  touchSpecializations(before, after, touched, catalogs);
  touchAnnotations(before, after, touched);
  touchMarkings(before, after, touched);
  for (const id of touched) {
    const root = treeRootOf(after, id);
    if (root !== null) roots.add(root);
  }
  return roots;
}

/** Every materialized marking when the project's direction or drawing mode changed (every tree reads them). */
function touchProjectSettings(
  before: Project,
  after: Project,
  touched: Set<string>,
): void {
  if (before.direction === after.direction && before.drawingMode === after.drawingMode)
    return;
  for (const id of materializedIds(after)) touched.add(id);
}

/** The materialized markings of every container whose object is new or different. */
function touchContainers(before: Project, after: Project, touched: Set<string>): void {
  if (before.containers === after.containers) return;
  const was = new Map(before.containers.map((c) => [c.id, c]));
  const changed = new Set(
    after.containers.filter((c) => was.get(c.id) !== c).map((c) => c.id),
  );
  if (changed.size === 0) return;
  for (const m of after.markings)
    if (m.containerId !== null && changed.has(m.containerId)) touched.add(m.id);
}

/**
 * The markings whose component comes from a specialization that is new or different: with no catalogs, every one of
 * the library; with them, the whole library or only the changed types (`specLayoutChanges`) for a specialization the
 * two projects both have. One that only one of the projects has keeps the whole-library rule.
 */
function touchSpecializations(
  before: Project,
  after: Project,
  touched: Set<string>,
  catalogs: LayoutCatalogs | undefined,
): void {
  if (before.specializations === after.specializations) return;
  const { whole, types } = specializationChanges(before, after, catalogs);
  if (whole.size === 0 && types.size === 0) return;
  for (const a of after.annotations) {
    if (a.type === null) continue;
    if (whole.has(a.type.specId) || types.get(a.type.specId)?.has(a.type.typeId))
      touched.add(a.markingId);
  }
}

/** The libraries to lay out whole and, for the others that changed, the ids of their changed types. */
function specializationChanges(
  before: Project,
  after: Project,
  catalogs: LayoutCatalogs | undefined,
): { whole: Set<string>; types: Map<string, ReadonlySet<string>> } {
  const was = new Map(before.specializations.map((s) => [s.id, s]));
  const whole = new Set<string>();
  const types = new Map<string, ReadonlySet<string>>();
  for (const s of after.specializations) {
    const old = was.get(s.id);
    if (old === s) continue;
    const change =
      catalogs === undefined || old === undefined
        ? 'library'
        : changeOf(old, s, catalogs);
    if (change === 'library') whole.add(s.id);
    else if (change.size > 0) types.set(s.id, change);
  }
  return { whole, types };
}

/**
 * What changed in a library the two projects have. A catalog entry of another version than the specialization it is
 * for draws nothing (`markingComponent` matches them), so its layout is no base to compare with: the whole library.
 */
function changeOf(
  old: ProjectSpecialization,
  now: ProjectSpecialization,
  catalogs: LayoutCatalogs,
): 'library' | ReadonlySet<string> {
  const was = catalogs.before.get(now.id);
  const next = catalogs.after.get(now.id);
  if (was?.version !== old.version || next?.version !== now.version) return 'library';
  return specLayoutChanges(old.spec, now.spec, was, next);
}

/** The owner of each annotation that is new, different or gone. */
function touchAnnotations(before: Project, after: Project, touched: Set<string>): void {
  if (before.annotations === after.annotations) return;
  // Replaced and appended annotations only (the usual operation): read just those.
  const delta = diffItems(before.annotations, after.annotations, Infinity);
  if (delta !== null) {
    for (const [, a] of delta.changed) touched.add(a.markingId);
    for (const a of delta.added) touched.add(a.markingId);
    return;
  }
  const was = new Map(before.annotations.map((a) => [a.id, a]));
  for (const a of after.annotations) {
    if (was.get(a.id) !== a) touched.add(a.markingId);
    was.delete(a.id);
  }
  for (const gone of was.values()) touched.add(gone.markingId);
}

/**
 * The markings that are new or different, the tree each left (its former parent), the one it joined, the
 * materialized children under it (it may be their observation parent), the markings anchored to it and, when the order of the siblings
 * changed, the parents of the markings that moved.
 */
function touchMarkings(before: Project, after: Project, touched: Set<string>): void {
  if (before.markings === after.markings) return;
  const { children, anchoredBy } = projectIndex(after);
  const dependentsOf = (m: Marking) => [
    ...(children.get(m.id) ?? []),
    ...(anchoredBy.get(m.id) ?? []),
  ];
  // Replaced and appended markings only (same ids in the same places, so no sibling changed its order).
  const delta = diffItems(before.markings, after.markings, Infinity);
  if (delta !== null) {
    for (const [old, m] of delta.changed) touchChanged(m, old, dependentsOf(m), touched);
    for (const m of delta.added) touchChanged(m, undefined, dependentsOf(m), touched);
    return;
  }
  const was = new Map(before.markings.map((m) => [m.id, m]));
  for (const m of after.markings) {
    const old = was.get(m.id);
    was.delete(m.id);
    if (old === m) continue;
    touchChanged(m, old, dependentsOf(m), touched);
  }
  for (const gone of was.values()) if (gone.parentId !== null) touched.add(gone.parentId);
  touchReordered(before.markings, after.markings, touched);
}

/**
 * A marking that is new or different: itself, the parent it left and the one it joined, and the markings that read
 * its box (the children under it and the markings anchored to it, whose layout reads `$anchor.*`).
 */
function touchChanged(
  m: Marking,
  old: Marking | undefined,
  dependents: readonly Marking[],
  touched: Set<string>,
): void {
  touched.add(m.id);
  if (old?.parentId != null) touched.add(old.parentId);
  if (m.parentId !== null) touched.add(m.parentId);
  // The box of an observation parent is an input of the trees under it (decision 13), and an anchor's box of the
  // trees anchored to it.
  if (old === undefined || old.rect !== m.rect)
    for (const d of dependents) touched.add(d.id);
}

/** Same markings in another order: the parents whose children are not in the order they had. */
function touchReordered(
  was: readonly Marking[],
  now: readonly Marking[],
  touched: Set<string>,
): void {
  if (was.length !== now.length) return;
  const before = siblings(was);
  for (const [parentId, ids] of siblings(now)) {
    const old = before.get(parentId);
    if (parentId !== null && old !== undefined && !sameList(old, ids))
      touched.add(parentId);
  }
}

/** The ids of the children of each parent, in the order of the markings. */
function siblings(markings: readonly Marking[]): ReadonlyMap<string | null, string[]> {
  const out = new Map<string | null, string[]>();
  for (const m of markings) {
    const list = out.get(m.parentId);
    if (list === undefined) out.set(m.parentId, [m.id]);
    else list.push(m.id);
  }
  return out;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
