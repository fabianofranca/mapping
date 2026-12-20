import { materializedIds } from './nature';
import { projectIndex } from './projectIndex';
import type { Marking, Project } from './types';

// The edge rule of a laid-out child (stage #5491, D1, owner's decision 5 of #5498): a materialized marking that sits in
// the slot of a materialized parent is placed by the parent's layout, and may lie outside its container at its real
// layout position. The container clips every drawing at its edge. Everything else keeps the image as its limit: an
// observation marking, a tree's root (it slides back inside) and a canvas marking (it has no image). Pure.

/**
 * Whether the layout may leave the marking (partly) outside its container's image: a materialized marking of a
 * container whose stored parent is a materialized marking of the same container, neither floating nor decorative. The
 * parent's own slot layout is not read here (no catalog in the model): a child of a plain `none` slot keeps the
 * offset the person gave it, and the gestures still stop at the image (`rect-out-of-image` on their own checks).
 */
export function mayLieOutside(p: Project, marking: Marking): boolean {
  return materializedIds(p).has(marking.id) && underLaidOutParent(p, marking);
}

/**
 * Whether the marking sits in the slot of a materialized parent of its container (neither floating nor decorative):
 * `mayLieOutside` without asking the marking itself to be materialized, for a marking that is not in `p` yet (a paste
 * or a creation: its annotation is not there to be read).
 */
export function underLaidOutParent(p: Project, marking: Marking): boolean {
  if (marking.parentId === null || marking.containerId === null) return false;
  if (marking.floating || marking.decorative) return false;
  if (!materializedIds(p).has(marking.parentId)) return false;
  const parent = projectIndex(p).markings.get(marking.parentId);
  return (
    parent !== undefined &&
    !parent.floating &&
    !parent.decorative &&
    parent.containerId === marking.containerId
  );
}
