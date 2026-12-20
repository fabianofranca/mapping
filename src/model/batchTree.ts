import { BatchRuleError, createBatchMarking, type SlotChildFit } from './batchMarkings';
import type {
  CreatedBatchMarking,
  CreateMarkingArgs,
  MarkingContext,
} from './batchMarkings';
import type { IconSet } from './components/icons';
import type { ComponentType } from './componentMarkings';
import { ModelError } from './errors';
import {
  capProblems,
  scanIntentTree,
  type TreeNode,
  type TreeProblem,
} from './intentTree';
import { iconValueHint, iconValueMessage, withArticle } from './iconValueHint';
import { isRecord } from './isRecord';
import { projectIndex } from './projectIndex';
import { fieldOf, findSpecType } from './specLookup';
import { typeSlots } from './specSlots';
import { checkSimpleValue, isEmptyValue } from './typed';
import type { SpecAnnotationType, SpecColumn, SpecSimpleColumn } from './spec';
import type { AnnotationTypeRef, JsonValue, Marking, Project } from './types';

// The creation rule of an intent tree (`docs/TREE-FORMAT.md`). Two passes over the same tree: the first lists every
// problem of the tree by node path (the shape, the types, the fields, the slots and the aliases) and creates nothing;
// the second creates the nodes in pre-order, each through `createBatchMarking`, so the project is the one a list of
// `create_marking` operations leaves. Pure: the caller gives the references, the aliases and the annotation hooks
// through the context, as it does for `create_marking`.

/** Where a tree's aliases live: the caller's (the batch's) table, shared with the operations around the tree. */
export interface TreeAliases {
  /** The alias is already defined (by the batch or by an earlier node of the tree). */
  taken(alias: string): boolean;
  /** Defines the alias of a node's marking or annotation, once the node is created. */
  define(alias: string, kind: 'marking' | 'annotation', id: string): void;
  /** Takes back an alias the tree defined, when the tree fails: a tree with a problem leaves no alias behind. */
  forget(alias: string): void;
}

/** An error of the caller's own (the MCP's `ToolError`) that a node's creation raised, as a problem of that node. */
export interface ForeignProblem {
  readonly code: TreeProblem['code'];
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export interface TreeContext extends MarkingContext {
  readonly aliases: TreeAliases;
  /**
   * Reads an error that is neither the model's nor the batch's rule (the caller's references and aliases raise their
   * own): a problem of the node it came from, or `null` when the error is not the tree's and must go on.
   */
  readonly foreign?: (error: unknown) => ForeignProblem | null;
  /**
   * Told of each marking the tree creates, before its children are: the caller's references resolve against the
   * project it knows, which does not have the tree's own markings yet, so it learns their ids here.
   */
  readonly created?: (markingId: string) => void;
}

/** The arguments of the operation: where the tree goes and the tree itself, as it came (checked, not trusted). */
export interface CreateTreeArgs {
  /** A new tree in a container: its root starts at `at`. Exactly one of `container` and `inside`. */
  readonly container?: string | undefined;
  /** A new tree in a marking: the root goes inside it, in the slot the root names or the first that takes it. */
  readonly inside?: string | undefined;
  /** Where the root starts (the container's corner by default); ignored inside a component with a slot. */
  readonly at?: { readonly x: number; readonly y: number } | undefined;
  readonly tree: unknown;
}

export interface TreeProblems {
  /** At most 100, and one last entry that counts the ones left out. */
  readonly problems: readonly TreeProblem[];
  readonly omitted: number;
  /** The nodes of the tree in pre-order (empty past a limit). */
  readonly nodes: readonly TreeNode[];
}

/** A node created: the marking, its annotation and the notes the creation made. */
export interface CreatedTreeNode {
  /** The node path: `tree.children[1]`. */
  readonly node: string;
  readonly markingId: string;
  readonly annotationId: string | null;
  /** The marking as the returned project stores it (after the whole tree was created). */
  readonly marking: Marking;
  readonly typeRef: AnnotationTypeRef | null;
  readonly componentName: string | null;
  readonly notes: readonly string[];
  /** Set for a node inside a slot: the batch decides its "did not fit" warning once the project is laid out. */
  readonly slotChild?: SlotChildFit;
  readonly alias?: string;
  readonly annotationAlias?: string;
}

export type TreeOutcome =
  | {
      readonly ok: true;
      readonly project: Project;
      readonly created: readonly CreatedTreeNode[];
    }
  | {
      readonly ok: false;
      /** The project given, untouched. */
      readonly project: Project;
      readonly problems: readonly TreeProblem[];
      readonly omitted: number;
    };

/** Progress of the creation: the node just created (or skipped), how many are done and the total. */
export interface TreeStep {
  readonly node: string;
  readonly done: number;
  readonly total: number;
}

const ALIAS = /^\$[A-Za-z0-9_-]+$/;

// ---------------------------------------------------------------------------
// The first pass

export function problemAt(
  node: string | undefined,
  code: TreeProblem['code'],
  message: string,
  details?: Readonly<Record<string, unknown>>,
  cause?: Error,
): TreeProblem {
  return {
    ...(node === undefined ? {} : { node }),
    code,
    message,
    ...(details === undefined ? {} : { details }),
    ...(cause === undefined ? {} : { cause }),
  };
}

/** The problem a rule of the batch or of the model raised; any other error is not the tree's and goes on. */
export function problemOf(
  ctx: TreeContext,
  node: string | undefined,
  error: unknown,
): TreeProblem {
  if (error instanceof BatchRuleError) {
    return problemAt(node, error.code, error.message, error.details, error);
  }
  if (error instanceof ModelError) {
    return problemAt(node, error.code, error.message, error.data, error);
  }
  const foreign = ctx.foreign?.(error) ?? null;
  if (foreign === null || !(error instanceof Error)) throw error;
  return problemAt(node, foreign.code, foreign.message, foreign.details, error);
}

function isPosition(value: unknown): value is { x: number; y: number } {
  if (typeof value !== 'object' || value === null) return false;
  const { x, y } = value as { x?: unknown; y?: unknown };
  return Number.isFinite(x) && Number.isFinite(y);
}

/** The problems of the operation's own arguments: no node. */
function argumentProblems(args: CreateTreeArgs): TreeProblem[] {
  const found: TreeProblem[] = [];
  if ((args.container === undefined) === (args.inside === undefined)) {
    found.push(
      problemAt(
        undefined,
        'invalid-arguments',
        'give exactly one of `container` (a new tree, started at `at` or at the corner) and `inside` (the marking that receives the tree)',
      ),
    );
  }
  const { at } = args;
  const position = at as unknown;
  if (position !== undefined && !isPosition(position)) {
    found.push(
      problemAt(
        undefined,
        'invalid-arguments',
        '`at` is a position: `{ x, y }`, two numbers in pixels of the container',
      ),
    );
  }
  return found;
}

export interface Resolved {
  readonly typeRef: AnnotationTypeRef;
  readonly component: ComponentType;
}

/** The node's type and its component, or the problem that says why a tree cannot create it. */
function resolveNode(
  ctx: TreeContext,
  p: Project,
  node: TreeNode,
): { resolved: Resolved } | { problem: TreeProblem } | null {
  if (node.type === null) return null;
  let typeRef: AnnotationTypeRef;
  try {
    typeRef = ctx.refs.type(node.type);
  } catch (error) {
    return { problem: problemOf(ctx, node.path, error) };
  }
  const component = ctx.refs.componentType(p, typeRef);
  if (component !== null) return { resolved: { typeRef, component } };
  return {
    problem: problemAt(
      node.path,
      'invalid-arguments',
      `the type "${typeRef.specId}/${typeRef.typeId}" has no component: a tree creates instances of component types only (a type without one goes through create_marking, with a \`rect\`)`,
      { type: `${typeRef.specId}/${typeRef.typeId}` },
    ),
  };
}

/** The problem of a table value (a list of rows, or `null`), or `null`; the rows are checked by the creation. */
function tableProblem(node: string, path: string, value: JsonValue): TreeProblem | null {
  return value === null || Array.isArray(value)
    ? null
    : problemAt(node, 'invalid-value', `field ${path}: a table is a list of rows`, {
        key: path,
      });
}

/** The problem of a plain value (string, number, enum, date…) of a field at `path`, or `null`. */
function simpleProblem(
  node: string,
  path: string,
  field: SpecSimpleColumn,
  value: JsonValue,
  icons?: IconSet,
): TreeProblem | null {
  if (isEmptyValue(value, field)) return null;
  const bad = checkSimpleValue(field, value);
  if (bad === null) return null;
  if (bad === 'unknown-option') {
    return problemAt(
      node,
      bad,
      `field ${path}: "${String(value)}" is not one of its options`,
      { key: path, ...(field.type === 'enum' ? { options: field.options } : {}) },
    );
  }
  if (field.type === 'icon') return iconProblem(node, path, value, icons);
  return problemAt(
    node,
    bad,
    `field ${path}: the value is not ${withArticle(field.type)}`,
    { key: path },
  );
}

/** The `invalid-value` of an `icon` field: what the value is not, the accepted form and the name it would be (decision 17). */
function iconProblem(
  node: string,
  path: string,
  value: JsonValue,
  icons: IconSet | undefined,
): TreeProblem {
  const hint = iconValueHint(value, icons);
  return problemAt(node, 'invalid-value', iconValueMessage(path, value, hint), {
    key: path,
    ...hint,
  });
}

/**
 * The problems of an object value: a non-object is `invalid-value`, an unknown subfield `unknown-field`, and every
 * subfield is checked like a field of its type, at its dotted path (`null` clears and is always fine).
 */
function objectProblems(
  node: string,
  path: string,
  field: Extract<SpecColumn, { type: 'object' }>,
  value: JsonValue,
  icons?: IconSet,
): TreeProblem[] {
  if (value === null) return [];
  if (!isRecord(value)) {
    return [
      problemAt(
        node,
        'invalid-value',
        `field ${path}: an object takes an object of its subfields`,
        {
          key: path,
        },
      ),
    ];
  }
  return Object.entries(value).flatMap(([key, inner]) => {
    const at = `${path}.${key}`;
    const sub = field.fields.find((f) => f.key === key);
    return sub === undefined
      ? [
          problemAt(node, 'unknown-field', `the object has no subfield "${at}"`, {
            key: at,
            fields: field.fields.map((f) => f.key),
          }),
        ]
      : cellProblems(node, at, sub, inner, icons);
  });
}

/** The problems of one value of a field or subfield at `path` (a `ref` is left to the creation, which resolves the alias). */
function cellProblems(
  node: string,
  path: string,
  field: SpecColumn,
  value: JsonValue,
  icons?: IconSet,
): TreeProblem[] {
  if (field.type === 'ref') return [];
  if (field.type === 'object') return objectProblems(node, path, field, value, icons);
  const found =
    field.type === 'table'
      ? tableProblem(node, path, value)
      : simpleProblem(node, path, field, value, icons);
  return found === null ? [] : [found];
}

/** The problems of one value of `values`. */
function valueProblemsOf(
  type: SpecAnnotationType,
  node: string,
  key: string,
  value: JsonValue,
  icons?: IconSet,
): TreeProblem[] {
  const field = fieldOf(type, key);
  if (field === null) {
    return [
      problemAt(node, 'unknown-field', `the type "${type.id}" has no field "${key}"`, {
        key,
        fields: type.fields.map((f) => f.key),
      }),
    ];
  }
  return cellProblems(node, key, field, value, icons);
}

function valueProblems(p: Project, node: TreeNode, resolved: Resolved): TreeProblem[] {
  if (node.values === undefined) return [];
  const type = findSpecType(p, resolved.typeRef)?.type;
  if (type === undefined) return [];
  const icons = resolved.component.component.resolvedIcons;
  const found: TreeProblem[] = [];
  for (const [key, value] of Object.entries(node.values)) {
    found.push(...valueProblemsOf(type, node.path, key, value, icons));
  }
  return found;
}

/** The slots a parent's component names (the ones with an id), as `create_marking` lists them. */
function slotsOf(p: Project, parent: Resolved): readonly { id: string; name: string }[] {
  return typeSlots(
    p,
    parent.typeRef.specId,
    parent.typeRef.typeId,
    parent.component.component,
  )
    .filter((slot) => slot.id !== '')
    .map((slot) => ({ id: slot.id, name: slot.name }));
}

/** A parent whose component has no slot takes no children: one problem at the parent, not one per child. */
function holderProblem(node: TreeNode, resolved: Resolved): TreeProblem | null {
  if (node.childCount === 0 || resolved.component.container) return null;
  return problemAt(
    node.path,
    'invalid-parent',
    `the type "${resolved.typeRef.specId}/${resolved.typeRef.typeId}" draws a component with no slot, so it takes no children (see list_components: only a component with a slot, such as Column or Row, receives children)`,
    { children: node.childCount },
  );
}

/** The `slot` a node names: the root's only with `inside`; a child's one of its parent's slots. */
function slotProblem(
  p: Project,
  rootTakesSlot: boolean,
  node: TreeNode,
  parent: Resolved | null,
): TreeProblem | null {
  if (node.slot === undefined) return null;
  if (node.parent === null) {
    return !rootTakesSlot
      ? problemAt(
          node.path,
          'invalid-arguments',
          '`slot` of the root only applies with `inside` (the component whose slot receives the tree)',
        )
      : null;
  }
  if (parent === null || !parent.component.container) return null;
  const slots = slotsOf(p, parent);
  if (slots.some((slot) => slot.id === node.slot)) return null;
  return problemAt(
    node.path,
    'invalid-arguments',
    `the parent has no slot "${node.slot}"; use one of its slots (see \`slots\` in get_marking)`,
    { detail: { slots } },
  );
}

/** An alias of the node: a name like `$name`, free in the batch and in the tree so far. */
function aliasProblem(
  ctx: TreeContext,
  node: string,
  alias: string | undefined,
  seen: Set<string>,
): TreeProblem | null {
  if (alias === undefined) return null;
  if (!ALIAS.test(alias)) {
    return problemAt(node, 'invalid-alias', `an alias is a name like "$name": ${alias}`, {
      alias,
    });
  }
  if (seen.has(alias) || ctx.aliases.taken(alias)) {
    return problemAt(node, 'duplicate-alias', `alias repeated in the batch: ${alias}`, {
      alias,
    });
  }
  seen.add(alias);
  return null;
}

/** The problems of one node: its type and component, its values, whether it holds children, its slot and aliases. */
export function nodeProblemsOf(
  ctx: TreeContext,
  p: Project,
  rootTakesSlot: boolean,
  node: TreeNode,
  parent: Resolved | null,
  seen: Set<string>,
): { found: TreeProblem[]; resolved: Resolved | null } {
  const found: TreeProblem[] = [];
  const mine = resolveNode(ctx, p, node);
  const resolved = mine !== null && 'resolved' in mine ? mine.resolved : null;
  if (mine !== null && 'problem' in mine) found.push(mine.problem);
  if (resolved !== null) {
    found.push(...valueProblems(p, node, resolved));
    const holder = holderProblem(node, resolved);
    if (holder !== null) found.push(holder);
  }
  const slot = slotProblem(p, rootTakesSlot, node, parent);
  if (slot !== null) found.push(slot);
  for (const alias of [node.as, node.annotationAs]) {
    const bad = aliasProblem(ctx, node.path, alias, seen);
    if (bad !== null) found.push(bad);
  }
  return { found, resolved };
}

/** The problems of the nodes against the applied libraries, in pre-order. */
function nodeProblems(
  ctx: TreeContext,
  p: Project,
  args: CreateTreeArgs,
  nodes: readonly TreeNode[],
): TreeProblem[] {
  const found: TreeProblem[] = [];
  const resolved: (Resolved | null)[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    const parent = node.parent === null ? null : (resolved[node.parent] ?? null);
    const checked = nodeProblemsOf(ctx, p, args.inside !== undefined, node, parent, seen);
    resolved.push(checked.resolved);
    found.push(...checked.found);
  }
  return found;
}

/**
 * The first pass: every problem of the tree at once, by node, and nothing created. The shape problems come first
 * (a node that is not an object, an unknown key, a limit), then the ones that need the libraries. An empty list
 * means the second pass starts; it can still refuse a node for what only the creation shows (a reference, a full
 * slot's type).
 */
export function checkBatchTree(
  ctx: TreeContext,
  p: Project,
  args: CreateTreeArgs,
): TreeProblems {
  const scan = scanIntentTree(args.tree);
  const found = [
    ...argumentProblems(args),
    ...inNodeOrder([...scan.problems, ...nodeProblems(ctx, p, args, scan.nodes)]),
  ];
  return { ...capProblems(found), nodes: scan.nodes };
}

/** The indices a node path walks: `tree.children[1].children[0]` is `[1, 0]`; the root and no node are `[]`. */
function pathKey(path: string | undefined): number[] {
  return [...(path ?? '').matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]));
}

/**
 * The problems in the order of the nodes (pre-order: a node before its children, the children in order), the ones of
 * a node in the order they were found. Without a node (a limit) they stay first.
 */
export function inNodeOrder(found: readonly TreeProblem[]): TreeProblem[] {
  const keyed = found.map((problem, order) => ({
    problem,
    order,
    key: pathKey(problem.node),
  }));
  const compare = (a: number[], b: number[]): number => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) return a[i]! - b[i]!;
    }
    return a.length - b.length;
  };
  return keyed
    .sort((a, b) => compare(a.key, b.key) || a.order - b.order)
    .map((entry) => entry.problem);
}

// ---------------------------------------------------------------------------
// The creation

/** The place of the root: a container's corner (or `at`), or inside the marking (`at` only where it counts). */
function rootPlace(args: CreateTreeArgs): CreateMarkingArgs {
  if (args.container !== undefined) {
    return { container: args.container, at: args.at ?? { x: 0, y: 0 } };
  }
  return { inside: args.inside, ...(args.at === undefined ? {} : { at: args.at }) };
}

/** The `create_marking` of a node: the root by its place, any other inside its parent's marking. */
function nodeArgs(
  args: CreateTreeArgs,
  node: TreeNode,
  parentId: string | null,
): CreateMarkingArgs {
  return {
    ...(parentId === null ? rootPlace(args) : { inside: parentId }),
    ...(node.slot === undefined ? {} : { slot: node.slot }),
    ...(node.align === undefined ? {} : { align: node.align }),
    ...(node.justify === undefined ? {} : { justify: node.justify }),
    ...(node.weight === undefined ? {} : { weight: node.weight }),
    ...(node.span === undefined ? {} : { span: node.span }),
    ...(node.name === undefined ? {} : { name: node.name }),
    annotation: {
      type: node.type ?? '',
      ...(node.values === undefined ? {} : { values: node.values }),
      ...(node.columns === undefined ? {} : { columns: node.columns }),
    },
  };
}

interface Progress {
  project: Project;
  /** The nodes created, by their index in the pre-order list; a node that failed has none, and neither has its subtree. */
  readonly made: Map<number, CreatedTreeNode>;
  readonly problems: TreeProblem[];
  /** The aliases the tree defined so far, taken back if the tree fails. */
  readonly defined: string[];
}

export function defineAliases(
  ctx: TreeContext,
  node: TreeNode,
  markingId: string,
  annotationId: string | null,
  defined: string[],
) {
  if (node.as !== undefined) {
    ctx.aliases.define(node.as, 'marking', markingId);
    defined.push(node.as);
  }
  if (node.annotationAs !== undefined && annotationId !== null) {
    ctx.aliases.define(node.annotationAs, 'annotation', annotationId);
    defined.push(node.annotationAs);
  }
}

/** The record of a node just created: its marking, annotation and notes, and the aliases it defined. */
export function createdTreeNode(
  node: TreeNode,
  made: CreatedBatchMarking,
): CreatedTreeNode {
  return {
    node: node.path,
    markingId: made.markingId,
    annotationId: made.annotationId,
    marking: made.marking,
    typeRef: made.typeRef,
    componentName: made.componentName,
    notes: made.notes,
    ...(made.slotChild === null ? {} : { slotChild: made.slotChild }),
    ...(node.as === undefined ? {} : { alias: node.as }),
    ...(node.annotationAs === undefined ? {} : { annotationAlias: node.annotationAs }),
  };
}

/** Creates one node (skipped when its parent was not created); a refusal of the model is a problem of the node. */
function createNode(
  ctx: TreeContext,
  args: CreateTreeArgs,
  nodes: readonly TreeNode[],
  index: number,
  progress: Progress,
): void {
  const node = nodes[index]!;
  const parent = node.parent === null ? null : progress.made.get(node.parent);
  if (parent === undefined) return;
  try {
    const made = createBatchMarking(
      ctx,
      progress.project,
      nodeArgs(args, node, parent?.markingId ?? null),
    );
    progress.project = made.project;
    ctx.created?.(made.markingId);
    defineAliases(ctx, node, made.markingId, made.annotationId, progress.defined);
    progress.made.set(index, createdTreeNode(node, made));
  } catch (error) {
    progress.problems.push(problemOf(ctx, node.path, error));
  }
}

/** Each node with the marking as the final project stores it: a later child can settle or move an earlier one. */
function withStoredMarkings(progress: Progress): CreatedTreeNode[] {
  const markings = projectIndex(progress.project).markings;
  return [...progress.made.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, made]) => ({
      ...made,
      marking: markings.get(made.markingId) ?? made.marking,
    }));
}

/**
 * The tree's creation, one node at a time: the generator yields after each node (the caller reports the progress)
 * and returns the outcome. The first pass runs before anything is created. A node the model refuses is a problem of
 * its own, its subtree is skipped and its siblings still go on, so one run lists them all; the project returned
 * then is the one given.
 */
export function* createBatchTreeSteps(
  ctx: TreeContext,
  p: Project,
  args: CreateTreeArgs,
): Generator<TreeStep, TreeOutcome, undefined> {
  const checked = checkBatchTree(ctx, p, args);
  if (checked.problems.length > 0) {
    return {
      ok: false,
      project: p,
      problems: checked.problems,
      omitted: checked.omitted,
    };
  }
  const nodes = checked.nodes;
  const progress: Progress = { project: p, made: new Map(), problems: [], defined: [] };
  let kept = false;
  try {
    for (let index = 0; index < nodes.length; index++) {
      createNode(ctx, args, nodes, index, progress);
      yield { node: nodes[index]!.path, done: index + 1, total: nodes.length };
    }
    if (progress.problems.length > 0) {
      return { ok: false, project: p, ...capProblems(progress.problems) };
    }
    kept = true;
    return { ok: true, project: progress.project, created: withStoredMarkings(progress) };
  } finally {
    // Any exit but success (a problem, a cancel that stops the generator, an unexpected throw) takes the aliases back.
    if (!kept) for (const alias of progress.defined) ctx.aliases.forget(alias);
  }
}

/** `createBatchTreeSteps` run to its end. */
export function createBatchTree(
  ctx: TreeContext,
  p: Project,
  args: CreateTreeArgs,
): TreeOutcome {
  const steps = createBatchTreeSteps(ctx, p, args);
  for (let next = steps.next(); ; next = steps.next()) {
    if (next.done === true) return next.value;
  }
}
