import { projectIndex } from './projectIndex';
import type { Project } from './types';
import { siblingPositionsOfList, type InstanceSibling } from './components/sibling';

// Position among siblings (stage #5491, A4, decision 22): where a child sits in its parent's children, read by the
// drawing (`$sibling.*`) and by `get_code_hints` (`position`). Pure, no DOM.

/** A child's place among its siblings: `index` from 0, `count` of the group and whether it is the first or the last one. */
export type SiblingPosition = InstanceSibling;

const NO_POSITIONS: ReadonlyMap<string, SiblingPosition> = new Map();
const cache = new WeakMap<object, ReadonlyMap<string, SiblingPosition>>();

/**
 * The position of every marking that has a parent, by id (a root has no siblings: it is absent). One pass over the
 * index's `children`, memoized by the project index, so reading it for every marking of a drawing costs one pass.
 */
export function siblingPositions(p: Project): ReadonlyMap<string, SiblingPosition> {
  const { children } = projectIndex(p);
  const known = cache.get(children);
  if (known !== undefined) return known;
  const all = new Map<string, SiblingPosition>();
  for (const [parentId, kids] of children) {
    if (parentId === null) continue;
    for (const [id, position] of siblingPositionsOfList(kids)) all.set(id, position);
  }
  const result = all.size === 0 ? NO_POSITIONS : all;
  cache.set(children, result);
  return result;
}

/** The marking's position among its siblings; `undefined` for a root (no parent, so no siblings). */
export function siblingPositionOf(
  p: Project,
  markingId: string,
): SiblingPosition | undefined {
  return siblingPositions(p).get(markingId);
}
