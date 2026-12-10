import { MAX_TREE_NODES } from '../src/model/intentTree';
import { ToolError } from './errors';
import type { OperationError } from './batch';
import type { Operation } from './operations';
import { MAX_FILE_OPERATIONS, MAX_WRITE_OPERATIONS } from './operationsFile';

// The `create_tree` operation's own pieces (stage #3590, phase IT2): what the batch needs around the model's creation
// (`src/model/batchTree.ts`): where the tree goes, the limits of a whole batch, the aliases a tree declares and the
// failure that carries every problem of the tree at once. The tree's format and rules are in `docs/TREE-FORMAT.md`.

export type CreateTreeOp = Extract<Operation, { op: 'create_tree' }>;
export type UpdateTreeOp = Extract<Operation, { op: 'update_tree' }>;

/** The most nodes the trees of one batch have together in the read-only tools (`plan_changes`, the renders). */
export const MAX_BATCH_TREE_NODES = MAX_FILE_OPERATIONS;

/** The most nodes the trees of one batch have together in the tools that write (`propose_changes`, `revise_proposal`). */
export const MAX_WRITE_TREE_NODES = MAX_WRITE_OPERATIONS;

const fmt = (n: number): string => n.toLocaleString('en-US');

/** A tree goes in a container or inside a marking, one of the two. */
export function requireTreePlace(op: CreateTreeOp): void {
  if ((op.container === undefined) === (op.inside === undefined)) {
    throw new ToolError(
      'invalid-arguments',
      'provide `container` (a new tree in a container) or `inside` (a marking that receives it), one of the two',
    );
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Walks the nodes of a loosely typed tree, in order, without recursion (a tree of any depth cannot overflow the stack). */
function* walkNodes(tree: unknown): Generator<Record<string, unknown>> {
  const pending: unknown[] = [tree];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!isObject(node)) continue;
    yield node;
    const { children } = node;
    if (Array.isArray(children)) {
      for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
    }
  }
}

/** How many nodes the tree has (the objects of `children`, whatever else is wrong with them). */
export function countTreeNodes(tree: unknown): number {
  return [...walkNodes(tree)].length;
}

/** Every alias the tree declares (`as` and `annotationAs`), in the order of the nodes. */
export function declaredAliases(tree: unknown): string[] {
  const names: string[] = [];
  for (const node of walkNodes(tree)) {
    for (const key of ['as', 'annotationAs']) {
      const name = node[key];
      if (typeof name === 'string') names.push(name);
    }
  }
  return names;
}

/**
 * The trees of a batch have a sum limit: a tree over it is that operation's `invalid-arguments`, with the count and
 * the limit. A tree over its own limit (1,000 nodes) is left to the model's check, which says so.
 */
export function checkBatchBudget(count: number, taken: number, limit: number): void {
  if (count > MAX_TREE_NODES || taken + count <= limit) return;
  throw new ToolError(
    'invalid-arguments',
    `the trees of the batch would have ${fmt(taken + count)} nodes in all (this one has ${fmt(count)}), and the limit is ${fmt(limit)}: ${
      limit < MAX_BATCH_TREE_NODES
        ? `split the batch and propose each part on its own (plan_changes takes up to ${fmt(MAX_BATCH_TREE_NODES)})`
        : 'split the batch'
    }`,
    { nodes: count, limit },
  );
}

/** The levels of the nodes created (the root is level 1): the deepest node path. */
export function levelsOf(paths: readonly string[]): number {
  let deepest = 0;
  for (const path of paths) {
    deepest = Math.max(deepest, path.split('.children[').length);
  }
  return deepest;
}

/** A tree with problems: one error of the batch per problem, and the aliases the tree declares, which become unavailable. */
export class TreeFailure extends Error {
  constructor(readonly errors: readonly OperationError[]) {
    super(errors[0]?.message ?? 'the tree has problems');
    this.name = 'TreeFailure';
  }
}

/** The warning of a root placed `inside` a component with a slot that was given an `at`: the slot's layout decides. */
export function ignoredAtNote(target: string): string {
  return `\`at\` was ignored: the slot's layout of ${target} decides where the tree goes`;
}

/** The `hint` of a valid plan whose trees have more nodes than a proposal takes. */
export function treeHint(nodes: number): string {
  return `the trees of this batch have ${fmt(nodes)} nodes in all, and propose_changes takes at most ${fmt(MAX_WRITE_TREE_NODES)}: split the batch and propose each part on its own`;
}
