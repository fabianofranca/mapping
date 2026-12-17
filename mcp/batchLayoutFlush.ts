import { treeRootOf } from '../src/model/materializedTrees';
import { projectIndex } from '../src/model/projectIndex';
import type { Project } from '../src/model/types';
import type { Operation } from './operations';

/** A marking an operation created or changed: the operation's index and, for a `create_tree` item, its node. */
export interface TouchedMarking {
  readonly id: string;
  readonly op: number;
  readonly node?: string;
}

/** The operation (and node) that made or last changed a tree. */
export interface LayoutPlace {
  readonly op: number;
  readonly node?: string;
}

/**
 * The place of a layout warning (stage #4002, decision 27): the last operation that created or changed the marking the
 * warning names (its `label` is the marking's name or id), looked for in the tree the step laid out first and then in
 * the whole batch; a warning with no such label gets the last operation that created or changed a marking of the tree
 * with this root. A tree the batch did not touch has none.
 */
export function placeOfWarning(
  p: Project,
  root: string,
  warning: { readonly params: Readonly<Record<string, string | number>> },
  touched: readonly TouchedMarking[],
): LayoutPlace | undefined {
  const { markings } = projectIndex(p);
  const label = warning.params.label;
  const named = (entry: TouchedMarking): boolean =>
    typeof label === 'string' &&
    (entry.id === label || markings.get(entry.id)?.name === label);
  const last = (
    match: (entry: TouchedMarking) => boolean,
  ): TouchedMarking | undefined => {
    for (let i = touched.length - 1; i >= 0; i--) {
      if (match(touched[i]!)) return touched[i];
    }
    return undefined;
  };
  // A warning that quotes a value (a text, a missing character) or a name (an unknown icon) belongs to the marking that
  // carries it (CL1, P2; CL2, T2).
  const quoted = warning.params.value ?? warning.params.name;
  const carries = (entry: TouchedMarking): boolean => {
    if (quoted === undefined || String(quoted) === '') return false;
    const text = String(quoted);
    return (projectIndex(p).annotationsByMarking.get(entry.id) ?? []).some((a) =>
      JSON.stringify(a.values).includes(text),
    );
  };
  const found =
    last((e) => named(e) && treeRootOf(p, e.id) === root) ??
    last(named) ??
    last((e) => carries(e) && treeRootOf(p, e.id) === root) ??
    last((e) => treeRootOf(p, e.id) === root);
  if (found === undefined) return undefined;
  return { op: found.op, ...(found.node === undefined ? {} : { node: found.node }) };
}

// The blind list of the batch's layout (stage #3560, decision 5): the operations that never read the geometry of a
// materialized tree, so the batch only marks the trees they touch as pending and lays them out at its next flush (before
// an operation that is not on this list, and at the end of the batch). The list only shrinks: a case of
// `tests/mcp/batchLayoutParity.test.ts` that differs between the deferred and the per-operation layout takes that operation
// (or that argument condition) off it.
//
// A `create_marking` with `inside` a marking of either nature that has no `anchor` is blind too (stage #3596, CS2): the step's
// line cites only the child's size and its "did not fit" warning is decided at the batch's end, from the laid-out project.
// An anchored target is snapped again by the layout, so its rectangle may be pending: that creation still flushes first.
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
export function isPlainCreation(op: Operation): boolean {
  return (
    op.op === 'create_marking' &&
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
