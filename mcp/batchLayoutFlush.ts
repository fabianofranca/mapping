import type { Operation } from './operations';

// The blind list of the batch's layout (stage #3560, decision 5): the operations that never read the geometry of a
// materialized tree, so the batch only marks the trees they touch as pending and lays them out at its next flush (before
// an operation that is not on this list, and at the end of the batch). The list only shrinks: a case of
// `tests/mcp/batchLayoutParity.test.ts` that differs between the deferred and the per-operation layout takes that operation
// (or that argument condition) off it.
//
// Off the list by the parity suite: `create_marking` with `inside` a marking that draws a component (a slot). The step's
// description cites the rectangle the child was placed at (`x`, `y`), which depends on the laid-out geometry of the
// slot's siblings, so only the per-operation layout reproduces that text. A creation `inside` an observation marking
// stays blind (its rectangle comes from the parent's own, which the layout moves only when the parent is anchored).
//
// A plain creation (a `rect` and nothing else that places it: no `inside`, `slot`, `anchor`, `near` or component annotation) is on
// it while no marking of the project is anchored (stage #3596, CS3): it settles among the observation markings, whose
// rectangles the layout only moves when they are anchored, so it does not read what a pending tree will write. Without
// this, every plain creation of a project with materialized markings paid a flush (about 0.35 ms each at 10,000 markings).
//
// Also off it by the review of the phase (the parity cases "loses its component annotation" and "created and deleted"):
// `create_annotation`, `delete_annotation` and `delete_layer` can change which markings are materialized, and the
// settle that follows decides parents by the geometry of the observation markings, so they find the pending trees
// laid out first. `update_annotation` only changes values and stays blind.

const BLIND_OPERATIONS: ReadonlySet<string> = new Set([
  'move_marking',
  'update_annotation',
  'create_layer',
  'update_layer',
  'move_layer',
  'update_project',
  'set_platform_repo',
  'remove_platform_repo',
  'set_doc_repo',
  'remove_doc_repo',
]);

/** The only arguments an `update_marking` may carry and stay blind: it renames or sets the source, nothing else. */
const BLIND_UPDATE_MARKING_KEYS: ReadonlySet<string> = new Set([
  'op',
  'marking',
  'name',
  'source',
]);

/**
 * A creation with a `rect` and nothing else that places it (no `inside`, `slot`, `anchor`, `near` or component
 * annotation): an observation marking whose parent the hierarchy settle decides among the observation markings.
 */
function isPlainCreation(op: Extract<Operation, { op: 'create_marking' }>): boolean {
  return (
    op.rect !== undefined &&
    op.inside === undefined &&
    op.slot === undefined &&
    op.anchor === undefined &&
    op.near === undefined &&
    op.annotation === undefined
  );
}

/**
 * Whether the operation can run before the pending trees are laid out: it does not read the geometry the layout
 * writes. `insideIsObservation` says whether the `inside` reference of a creation points to an observation marking
 * (the batch resolves aliases and ids). Every other operation (`create_marking` with a `rect`, `fit_marking`, `snap_to_anchor`, `wrap_items`, the
 * specialization, container, page and perspective operations, `delete_marking`, `update_marking` with geometry...) gets
 * the pending trees laid out first.
 */
export function isBlindOperation(
  op: Operation,
  insideIsObservation: (ref: string) => boolean,
  noAnchoredMarking: () => boolean,
): boolean {
  if (BLIND_OPERATIONS.has(op.op)) return true;
  if (op.op === 'create_marking') {
    if (isPlainCreation(op)) return noAnchoredMarking();
    return (
      op.inside !== undefined && op.anchor === undefined && insideIsObservation(op.inside)
    );
  }
  if (op.op === 'update_marking') {
    return Object.entries(op).every(
      ([key, value]) => value === undefined || BLIND_UPDATE_MARKING_KEYS.has(key),
    );
  }
  return false;
}
