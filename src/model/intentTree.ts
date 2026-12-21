import type { BatchColumns } from './batchAnnotations';
import type { BatchRuleCode } from './batchMarkings';
import { isRecord } from './isRecord';
import type { ModelErrorCode } from './errors';
import type { ChildAlign, JsonValue } from './types';
import {
  isChildAlign,
  isChildSpan,
  isChildWeight,
  isChildWeightFill,
} from './childLayout';

// The intent tree (`docs/TREE-FORMAT.md`): a node is a type, its values and its children, with no geometry.
// This module holds the node type, the check of its shape by node path and the limits of a tree. Pure: no
// project, no library and no browser API. The checks that need the applied libraries (the type, the fields, the
// slots) and the creation are in `batchTree.ts`.

/** The most nodes a tree holds. */
export const MAX_TREE_NODES = 1000;
/** The most levels a tree holds (the root is the first). */
export const MAX_TREE_DEPTH = 32;
/** The most problems listed for a tree; past it one last entry counts the rest. */
export const MAX_TREE_PROBLEMS = 100;

/** The node path of the root. */
export const ROOT_PATH = 'tree';

/** The keys of a node, in the order the documentation lists them. */
export const NODE_KEYS = [
  'type',
  'values',
  'columns',
  'name',
  'slot',
  'align',
  'justify',
  'weight',
  'weightFill',
  'span',
  'as',
  'annotationAs',
  'children',
  'ref',
] as const;

/** A node as the operation takes it and `get_tree` writes it. */
export interface IntentNode {
  readonly type: string;
  readonly values?: Readonly<Record<string, JsonValue>>;
  /** The custom columns of the `customColumns` table fields (stage #5100): only a creation takes them. */
  readonly columns?: BatchColumns;
  readonly name?: string | null;
  readonly slot?: string;
  /** The child's own layout in its parent's slot (stage #5491, decision 18). */
  readonly align?: ChildAlign;
  readonly justify?: ChildAlign;
  readonly weight?: number;
  readonly weightFill?: boolean;
  readonly span?: number;
  readonly as?: string;
  readonly annotationAs?: string;
  readonly children?: readonly IntentNode[];
  /** The reference of an existing instance: only `update_tree` takes it (`create_tree` refuses it). */
  readonly ref?: string;
}

/** The path of the `index`-th child of the node at `parent`: `tree.children[1].children[0]`. */
export function nodePath(parent: string, index: number): string {
  return `${parent}.children[${index}]`;
}

/**
 * The code of a problem: the one the same problem has in `create_marking` (no code of its own), the batch's, the
 * model's or, for a reference or an alias the caller resolves, the caller's own (the MCP's error codes).
 */
export type TreeProblemCode =
  BatchRuleCode | ModelErrorCode | (string & Record<never, never>);

/** One problem of a tree: at a node (`node`), or at the operation's own arguments (no `node`). */
export interface TreeProblem {
  readonly node?: string;
  readonly code: TreeProblemCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
  /** The error the model raised when it created the node, for whoever words it (the MCP's `describeError`). */
  readonly cause?: Error;
}

/** A node of the tree as the shape check reads it: only well-typed keys are kept, the rest is a problem. */
export interface TreeNode {
  readonly path: string;
  /** Index of the parent in the list, `null` for the root. */
  readonly parent: number | null;
  /** The levels above it: the root is at 0. */
  readonly depth: number;
  /** `null` when the node has no usable `type` (a problem was listed). */
  readonly type: string | null;
  readonly values: Readonly<Record<string, JsonValue>> | undefined;
  readonly columns: BatchColumns | undefined;
  readonly name: string | null | undefined;
  readonly slot: string | undefined;
  readonly align: ChildAlign | undefined;
  readonly justify: ChildAlign | undefined;
  readonly weight: number | undefined;
  readonly weightFill: boolean | undefined;
  readonly span: number | undefined;
  readonly as: string | undefined;
  readonly annotationAs: string | undefined;
  /** The reference of the existing instance the node updates (only read when the scan allows `ref`). */
  readonly ref: string | undefined;
  /** The number of children that are objects (the ones in the list). */
  readonly childCount: number;
}

export interface TreeScan {
  /** The object nodes, in pre-order (a node before its children, the children in order). Empty past a limit. */
  readonly nodes: readonly TreeNode[];
  /** Every problem, in the order found and with no cap. */
  readonly problems: readonly TreeProblem[];
}

export interface TreeCheck {
  readonly nodes: readonly TreeNode[];
  /** At most `MAX_TREE_PROBLEMS`, and one last entry that counts the ones left out. */
  readonly problems: readonly TreeProblem[];
  /** How many problems the cap left out. */
  readonly omitted: number;
}

function problem(
  node: string | undefined,
  message: string,
  details?: Readonly<Record<string, unknown>>,
): TreeProblem {
  return {
    ...(node === undefined ? {} : { node }),
    code: 'invalid-arguments',
    message,
    ...(details === undefined ? {} : { details }),
  };
}

const keyList = (keys: readonly string[]): string =>
  keys.map((key) => `\`${key}\``).join(', ');

/** The keys a creation accepts: `ref` belongs to the update of a tree only. */
const CREATION_KEYS = NODE_KEYS.filter((key) => key !== 'ref');

/** The keys an update accepts: the `columns` of an instance are changed with `update_annotation`. */
const UPDATE_KEYS = NODE_KEYS.filter((key) => key !== 'columns');

function unknownKeyMessage(key: string, allowRef: boolean): string {
  return key === 'rect'
    ? "`rect` is not a key of a node: a tree carries no geometry (the size comes from the type and the position from the parent's slot; only the root has a start point, `at`)"
    : `unknown key \`${key}\` of a node (the keys are ${keyList(allowRef ? UPDATE_KEYS : CREATION_KEYS)})`;
}

/** What a well-typed key of a node is: its check and the words for the message. */
const KEY_TYPES: Readonly<
  Record<(typeof NODE_KEYS)[number], { test: (value: unknown) => boolean; wants: string }>
> = {
  type: {
    test: (v) => typeof v === 'string' && v !== '',
    wants: 'a text (the annotation type)',
  },
  values: { test: (v) => isRecord(v), wants: "an object (the type's fields)" },
  columns: {
    test: (v) => isRecord(v),
    wants: 'an object (the columns of each `customColumns` table field)',
  },
  name: { test: (v) => v === null || typeof v === 'string', wants: 'a text or `null`' },
  slot: {
    test: (v) => typeof v === 'string',
    wants: "a text (the id of the parent's slot)",
  },
  align: { test: isChildAlign, wants: 'one of start, center, end, stretch' },
  justify: { test: isChildAlign, wants: 'one of start, center, end, stretch' },
  weight: { test: isChildWeight, wants: 'a number greater than 0' },
  weightFill: { test: isChildWeightFill, wants: 'true or false' },
  span: { test: isChildSpan, wants: 'an integer of at least 1' },
  as: { test: (v) => typeof v === 'string', wants: 'a text (an alias like `$name`)' },
  annotationAs: {
    test: (v) => typeof v === 'string',
    wants: 'a text (an alias like `$name`)',
  },
  children: { test: (v) => Array.isArray(v), wants: 'a list of nodes' },
  ref: {
    test: (v) => typeof v === 'string' && v !== '',
    wants: 'a text (the reference of an existing instance)',
  },
};

/** What a node's `ref` is when the operation does not update a tree (decision 7 of #3609). */
const REF_REFUSED = '`ref` names an existing instance: use update_tree to change it';

/** The type rule of a key, for the node keys only: `constructor` and the like are unknown keys. */
function keyType(key: string): (typeof KEY_TYPES)[keyof typeof KEY_TYPES] | undefined {
  return Object.hasOwn(KEY_TYPES, key)
    ? KEY_TYPES[key as keyof typeof KEY_TYPES]
    : undefined;
}

/** The problems of the keys of one node object. */
function keyProblems(
  path: string,
  node: Record<string, unknown>,
  allowRef: boolean,
): TreeProblem[] {
  const found: TreeProblem[] = [];
  for (const key of Object.keys(node)) {
    // A key set to `undefined` is no key (JSON cannot carry it): an in-process caller may build the node that way.
    if (node[key] === undefined) continue;
    if (key === 'ref' && !allowRef) {
      found.push(problem(path, REF_REFUSED, { key }));
      continue;
    }
    const kind = key === 'columns' && allowRef ? undefined : keyType(key);
    if (kind === undefined)
      found.push(problem(path, unknownKeyMessage(key, allowRef), { key }));
    else if (!kind.test(node[key])) {
      found.push(problem(path, `\`${key}\` of a node must be ${kind.wants}`, { key }));
    }
  }
  if (node.type === undefined)
    found.push(problem(path, '`type` is required in a node', { key: 'type' }));
  return found;
}

function typed<T>(node: Record<string, unknown>, key: string): T | undefined {
  const kind = keyType(key);
  return kind !== undefined && kind.test(node[key]) ? (node[key] as T) : undefined;
}

/** The node as the list keeps it: only the keys of the right type. */
function treeNode(
  path: string,
  parent: number | null,
  depth: number,
  node: Record<string, unknown>,
  allowRef: boolean,
): TreeNode {
  const children = typed<unknown[]>(node, 'children') ?? [];
  return {
    path,
    parent,
    depth,
    type: typed<string>(node, 'type') ?? null,
    values: typed<Record<string, JsonValue>>(node, 'values'),
    columns: typed<BatchColumns>(node, 'columns'),
    name: typed<string | null>(node, 'name'),
    slot: typed<string>(node, 'slot'),
    align: typed<ChildAlign>(node, 'align'),
    justify: typed<ChildAlign>(node, 'justify'),
    weight: typed<number>(node, 'weight'),
    weightFill: typed<boolean>(node, 'weightFill'),
    span: typed<number>(node, 'span'),
    as: typed<string>(node, 'as'),
    annotationAs: typed<string>(node, 'annotationAs'),
    ref: allowRef ? typed<string>(node, 'ref') : undefined,
    childCount: children.filter((child) => isRecord(child)).length,
  };
}

/** How many nodes and levels a tree has, without recursion (a tree of any depth is walked). */
function measure(tree: unknown): { nodes: number; levels: number } {
  let nodes = 0;
  let levels = 0;
  const stack: { value: unknown; level: number }[] = [{ value: tree, level: 1 }];
  for (let entry = stack.pop(); entry !== undefined; entry = stack.pop()) {
    nodes++;
    levels = Math.max(levels, entry.level);
    const children = isRecord(entry.value) ? entry.value.children : undefined;
    if (!Array.isArray(children)) continue;
    for (const child of children) stack.push({ value: child, level: entry.level + 1 });
  }
  return { nodes, levels };
}

/** The problems of the limits, at the operation (no node); empty within them. */
export function limitProblems(tree: unknown): TreeProblem[] {
  const { nodes, levels } = measure(tree);
  const found: TreeProblem[] = [];
  if (nodes > MAX_TREE_NODES) {
    found.push(
      problem(
        undefined,
        `the tree has ${nodes} nodes; a tree has at most ${MAX_TREE_NODES} (split it into trees of its own, each with \`inside\`)`,
        { nodes, limit: MAX_TREE_NODES },
      ),
    );
  }
  if (levels > MAX_TREE_DEPTH) {
    found.push(
      problem(
        undefined,
        `the tree has ${levels} levels; a tree has at most ${MAX_TREE_DEPTH}`,
        { levels, limit: MAX_TREE_DEPTH },
      ),
    );
  }
  return found;
}

/** What a scan accepts beyond the creation's shape. */
export interface ScanOptions {
  /** The node key `ref` (the reference of an existing instance): only the tree update takes it. */
  readonly allowRef?: boolean;
}

/**
 * Reads the shape of a tree: the object nodes in pre-order and every problem of the shape (a node that is not an
 * object, an unknown key, a key of the wrong type, a `children` that is not a list), by node path, and the limits.
 * A tree over a limit gives the limit's problem and no nodes. The problems are not capped (see `checkIntentTree`).
 * `rootPath` names the root in the node paths (`tree` for an operation; a pattern file's states use `states[0].tree`).
 */
export function scanIntentTree(
  tree: unknown,
  rootPath: string = ROOT_PATH,
  options: ScanOptions = {},
): TreeScan {
  const allowRef = options.allowRef === true;
  const limits = limitProblems(tree);
  if (limits.length > 0) return { nodes: [], problems: limits };
  const nodes: TreeNode[] = [];
  const problems: TreeProblem[] = [];
  type Pending = { value: unknown; path: string; parent: number | null; depth: number };
  const stack: Pending[] = [{ value: tree, path: rootPath, parent: null, depth: 0 }];
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    const { value, path, parent, depth } = next;
    if (!isRecord(value)) {
      problems.push(
        problem(
          path,
          `a node is an object (\`type\`, \`values\`, \`children\`, …); got ${describe(value)}`,
        ),
      );
      continue;
    }
    problems.push(...keyProblems(path, value, allowRef));
    const index = nodes.length;
    nodes.push(treeNode(path, parent, depth, value, allowRef));
    const children = typed<unknown[]>(value, 'children') ?? [];
    // Reversed, so the stack gives the children in order and a node still comes before its siblings' subtrees.
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({
        value: children[i],
        path: nodePath(path, i),
        parent: index,
        depth: depth + 1,
      });
    }
  }
  return { nodes, problems };
}

function describe(value: unknown): string {
  if (value === null) return '`null`';
  if (Array.isArray(value)) return 'a list';
  return typeof value === 'object' ? 'an object' : `a ${typeof value}`;
}

/** At most `MAX_TREE_PROBLEMS` problems and, past them, one last entry that says how many were left out. */
export function capProblems(found: readonly TreeProblem[]): {
  problems: TreeProblem[];
  omitted: number;
} {
  if (found.length <= MAX_TREE_PROBLEMS) return { problems: [...found], omitted: 0 };
  const omitted = found.length - MAX_TREE_PROBLEMS;
  return {
    problems: [
      ...found.slice(0, MAX_TREE_PROBLEMS),
      problem(
        undefined,
        `${omitted} more problem${omitted === 1 ? '' : 's'} left out: fix these and run it again`,
        { omitted },
      ),
    ],
    omitted,
  };
}

/** `scanIntentTree` with the cap of problems: what the operation reports for the shape alone. */
export function checkIntentTree(tree: unknown): TreeCheck {
  const scan = scanIntentTree(tree);
  return { nodes: scan.nodes, ...capProblems(scan.problems) };
}
