import { materializedIds } from './nature';
import { projectIndex } from './projectIndex';
import type { Marking, Project } from './types';

// The materialized trees (stage #3136, decision 9): the topmost materialized ancestor of a marking (its stored
// parent is an observation marking, a marking that is not materialized, or none) plus every materialized
// descendant through the stored parents. Pure, memoized by the markings and the annotations through
// `projectIndex` and `materializedIds`.

/** The root of the tree the marking belongs to; `null` when the marking is not materialized. */
export function treeRootOf(p: Project, markingId: string): string | null {
  const ids = materializedIds(p);
  if (!ids.has(markingId)) return null;
  const { markings } = projectIndex(p);
  let current = markingId;
  for (let hops = 0; hops <= markings.size; hops++) {
    const parentId = markings.get(current)?.parentId ?? null;
    if (parentId === null || !ids.has(parentId)) return current;
    current = parentId;
  }
  return current;
}

/** The root of every tree, in the order of the markings. */
export function treeRoots(p: Project): readonly string[] {
  const ids = materializedIds(p);
  if (ids.size === 0) return [];
  return p.markings.filter((m) => ids.has(m.id) && isRoot(p, m)).map((m) => m.id);
}

function isRoot(p: Project, marking: Marking): boolean {
  return marking.parentId === null || !materializedIds(p).has(marking.parentId);
}

/** The members of the tree: the root first, then the materialized descendants, top-down. */
export function treeMembers(p: Project, rootId: string): readonly string[] {
  const ids = materializedIds(p);
  const { children } = projectIndex(p);
  const out: string[] = [];
  const queue = [rootId];
  // An index cursor, not `shift()`: the walk stays linear in the size of the tree.
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i] as string;
    out.push(id);
    for (const child of children.get(id) ?? [])
      if (ids.has(child.id)) queue.push(child.id);
  }
  return out;
}
