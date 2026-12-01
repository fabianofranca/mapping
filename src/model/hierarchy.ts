import { materializedIds } from './nature';
import { projectIndex } from './projectIndex';
import type { Marking, Project } from './types';

/** Direct children of each marking (key `null` = markings with no parent), in array order. */
export function childrenIndex(
  markings: readonly Marking[],
): Map<string | null, Marking[]> {
  const index = new Map<string | null, Marking[]>();
  for (const m of markings) {
    const siblings = index.get(m.parentId);
    if (siblings) siblings.push(m);
    else index.set(m.parentId, [m]);
  }
  return index;
}

export function childrenOf(p: Project, markingId: string): Marking[] {
  return [...(projectIndex(p).children.get(markingId) ?? [])];
}

/** All descendants (children, grandchildren…), not including the marking itself. */
export function descendantsOf(p: Project, markingId: string): Marking[] {
  const index = projectIndex(p).children;
  const result: Marking[] = [];
  const stack = [...(index.get(markingId) ?? [])];
  while (stack.length > 0) {
    const m = stack.pop() as Marking;
    result.push(m);
    stack.push(...(index.get(m.id) ?? []));
  }
  return result;
}

/**
 * The descendants that move along with the marking on the canvas (stage #3087, decision 8): its stored
 * children (materialized markings) and theirs. An observation marking's geometric children are not among
 * them: the settle redoes them after the move, as it always did on the canvas.
 */
export function storedDescendantsOf(p: Project, markingId: string): Marking[] {
  const index = projectIndex(p).children;
  const materialized = materializedIds(p);
  const stored = (id: string): Marking[] =>
    (index.get(id) ?? []).filter((m) => materialized.has(m.id));
  const result: Marking[] = [];
  const stack = stored(markingId);
  while (stack.length > 0) {
    const m = stack.pop() as Marking;
    result.push(m);
    stack.push(...stored(m.id));
  }
  return result;
}

export function descendantIds(p: Project, markingId: string): Set<string> {
  return new Set(descendantsOf(p, markingId).map((m) => m.id));
}

/** Depth in the hierarchy: 0 for markings with no parent. */
export function depthOf(p: Project, markingId: string): number {
  const byId = projectIndex(p).markings;
  let depth = 0;
  let parentId = byId.get(markingId)?.parentId ?? null;
  while (parentId !== null && depth <= byId.size) {
    depth++;
    parentId = byId.get(parentId)?.parentId ?? null;
  }
  return depth;
}

/**
 * Markings in drawing order (stage #3350, decision 10): the pre-order traversal of the hierarchy. Each
 * root comes with its whole subtree before the next root, and roots and siblings keep the array order, as
 * in CSS and Compose's `Box`: a later root is drawn above an earlier root's tree. Every parent still appears
 * before its children (the inherited color and the slot clip read the parent first). Iterative and O(n).
 */
export function topDown(markings: readonly Marking[]): Marking[] {
  const ids = new Set(markings.map((m) => m.id));
  const index = childrenIndex(markings);
  const roots = markings.filter((m) => m.parentId === null || !ids.has(m.parentId));
  const result: Marking[] = [];
  // The stack holds what is still to visit; the next one to pop is the earliest, so each list is pushed reversed.
  const stack: Marking[] = [];
  for (let i = roots.length - 1; i >= 0; i--) stack.push(roots[i] as Marking);
  while (stack.length > 0) {
    const marking = stack.pop() as Marking;
    result.push(marking);
    const children = index.get(marking.id) ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i] as Marking);
  }
  return result;
}

/** Ancestors of the marking, from the parent up to the root. */
export function ancestorsOf(p: Project, markingId: string): Marking[] {
  const byId = projectIndex(p).markings;
  const result: Marking[] = [];
  let parentId = byId.get(markingId)?.parentId ?? null;
  while (parentId !== null && result.length <= byId.size) {
    const parent = byId.get(parentId);
    if (!parent) break;
    result.push(parent);
    parentId = parent.parentId;
  }
  return result;
}
