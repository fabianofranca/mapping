import { projectIndex } from './projectIndex';
import type { Project } from './types';
import { siblingPositionsOfList, type InstanceSibling } from './components/sibling';

// Position among siblings (stage #5491, A4, decision 22): where a child sits in its parent's children, read by the
// drawing (`$sibling.*`) and by `get_code_hints` (`position`). Pure, no DOM.

/** A child's place among its siblings: `index` from 0, `count` of the group and whether it is the first or the last one. */
export type SiblingPosition = InstanceSibling;

const groups = new WeakMap<object, ReadonlyMap<string, SiblingPosition>>();

/**
 * The marking's position among its siblings; `undefined` for a root (no parent, so no siblings). It reads only its
 * parent's children, memoized by that list: a layout pass makes one project version per tree, and going over every
 * group on each of them would grow with the square of the trees.
 */
export function siblingPositionOf(
  p: Project,
  markingId: string,
): SiblingPosition | undefined {
  const { markings, children } = projectIndex(p);
  const parentId = markings.get(markingId)?.parentId;
  const kids = parentId == null ? undefined : children.get(parentId);
  if (kids === undefined) return undefined;
  let positions = groups.get(kids);
  if (positions === undefined) {
    positions = siblingPositionsOfList(kids);
    groups.set(kids, positions);
  }
  return positions.get(markingId);
}
