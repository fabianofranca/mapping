import type { Operation } from './operations';

// The blind list of the batch's layout (stage #3560, decision 5): the operations that never read the geometry of a
// materialized tree, so the batch only marks the trees they touch as pending and lays them out at its next flush (before
// an operation that is not on this list, and at the end of the batch). The list only shrinks: a case of
// `tests/mcp/batchLayoutParity.test.ts` that differs between the deferred and the per-operation layout takes that operation
// (or that argument condition) off it.

const BLIND_OPERATIONS: ReadonlySet<string> = new Set([
  'move_marking',
  'create_annotation',
  'update_annotation',
  'delete_annotation',
  'create_layer',
  'update_layer',
  'move_layer',
  'delete_layer',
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
 * Whether the operation can run before the pending trees are laid out: it does not read the geometry the layout
 * writes. Every other operation (`create_marking` with a `rect`, `fit_marking`, `snap_to_anchor`, `wrap_items`, the
 * specialization, container, page and perspective operations, `delete_marking`, `update_marking` with geometry...) gets
 * the pending trees laid out first.
 */
export function isBlindOperation(op: Operation): boolean {
  if (BLIND_OPERATIONS.has(op.op)) return true;
  if (op.op === 'create_marking') return op.inside !== undefined && op.anchor === undefined;
  if (op.op === 'update_marking') {
    return Object.entries(op).every(
      ([key, value]) => value === undefined || BLIND_UPDATE_MARKING_KEYS.has(key),
    );
  }
  return false;
}
