import { z } from 'zod';
import { ToolError } from './errors';

/**
 * `select` (stage #5441, workstream D, decisions 30 and 31): an optional argument of the read tools, a JSON object
 * shaped like the answer, in the spirit of GraphQL, that says which parts of it the agent wants.
 *
 * - a key with `true` keeps that key whole;
 * - a key with an object keeps only the keys selected inside it, applied to each item when the value is a list;
 * - `"*"` selects inside every entry of an object keyed by id (`{ "types": { "*": { "symbol": true } } }`);
 * - the keys that say an answer is incomplete (`truncated`, `nextOffset`, `more`, `omitted`) always stay at the top of
 *   the answer (never inside the data, where a field of a project may have such a name);
 * - without `select` the answer is unchanged.
 *
 * A top-level key the tool's answer does not document, or an empty selection, is `invalid-arguments` with `known`
 * (the tool's top-level keys); a nested key the data lacks is simply absent. No text parser: `select` is data.
 */

type Json = Record<string, unknown>;

/** The keys that say an answer is incomplete: they stay whatever `select` asks. */
export const COMPLETENESS_KEYS: readonly string[] = [
  'truncated',
  'nextOffset',
  'more',
  'omitted',
];

/** The wildcard key: selects inside every entry of an object keyed by id. */
const WILDCARD = '*';

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What a (sub)selection is: `true`, or an object of subselections. */
export type Selection = true | { readonly [key: string]: Selection };

function refuse(message: string, known: readonly string[]): ToolError {
  return new ToolError('invalid-arguments', message, { known: [...known] });
}

/** Checks the shape of a selection (every value `true` or a non-empty object) and returns it typed. */
function checkSelection(
  value: unknown,
  path: string,
  known: readonly string[],
): Selection {
  if (value === true) return true;
  if (!isRecord(value))
    throw refuse(`select${path}: a value must be \`true\` or an object`, known);
  const entries = Object.entries(value);
  if (entries.length === 0)
    throw refuse(
      path === ''
        ? 'select is empty: name at least one key of the answer'
        : `select${path} is empty: use \`true\` to keep it whole`,
      known,
    );
  // Without a prototype: a `__proto__` key of the caller's JSON is an ordinary key, never the object's prototype.
  const checked: Record<string, Selection> = Object.create(null) as Record<
    string,
    Selection
  >;
  for (const [key, sub] of entries)
    checked[key] = checkSelection(sub, `${path}.${key}`, known);
  return checked;
}

/** Validates `select` against the tool's top-level keys. Throws `invalid-arguments` with `known`. */
export function parseSelect(select: unknown, known: readonly string[]): Selection {
  const checked = checkSelection(select, '', known);
  if (checked === true)
    throw refuse('select must be an object shaped like the answer', known);
  const unknown = Object.keys(checked).filter((key) => !known.includes(key));
  if (unknown.length > 0)
    throw refuse(
      `select: unknown key${unknown.length > 1 ? 's' : ''} ${unknown.map((k) => `\`${k}\``).join(', ')}; the answer has ${known.map((k) => `\`${k}\``).join(', ')}`,
      known,
    );
  return checked;
}

/** Applies a (sub)selection to a value: a list item by item, an object key by key, anything else as it is. */
function pick(value: unknown, selection: Selection): unknown {
  if (selection === true) return value;
  if (Array.isArray(value)) return value.map((item) => pick(item, selection));
  if (!isRecord(value)) return value;
  const wildcard = selection[WILDCARD];
  // Without a prototype, like the selection: a `__proto__` key of the data is kept as the key it is.
  const result: Json = Object.create(null) as Json;
  for (const [key, entry] of Object.entries(value)) {
    const sub = Object.hasOwn(selection, key) ? selection[key] : wildcard;
    if (sub !== undefined) result[key] = pick(entry, sub);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Node selection (stage #5492, phase C2, decisions 26 and 27)

/** A sub-selection for `key`: its own entry, else the wildcard's; `undefined` when the key is not selected. */
function sub(selection: Selection, key: string): Selection | undefined {
  if (selection === true) return true;
  return Object.hasOwn(selection, key) ? selection[key] : selection[WILDCARD];
}

const list = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);

/** How many nodes a tree node holds: itself, its children and those of its annotations (slots, targets). */
function countNodes(node: Json): number {
  return (
    1 +
    list(node.children).reduce((n, c) => n + countNodes(c), 0) +
    list(node.annotations).reduce((n, a) => n + countInAnnotation(a), 0)
  );
}

/** The nodes inside an annotation: its slot arguments' children and its targets' (with the linked ones). */
function countInAnnotation(annotation: Json): number {
  let total = 0;
  for (const arg of list(annotation.args))
    total += list(arg.children).reduce((n, c) => n + countNodes(c), 0);
  for (const target of list(annotation.targets)) {
    if (isRecord(target.annotation)) total += countInAnnotation(target.annotation);
    total += list(target.children).reduce((n, c) => n + countNodes(c), 0);
  }
  return total + list(annotation.linked).reduce((n, l) => n + countInAnnotation(l), 0);
}

/** How many nodes a dropped value holds, by the kind of object and the key it was dropped from. */
const DROPPED: Readonly<
  Record<string, Readonly<Record<string, (value: unknown) => number>>>
> = {
  node: {
    annotations: (value) => list(value).reduce((n, a) => n + countInAnnotation(a), 0),
  },
  annotation: {
    args: (value) => countInAnnotation({ args: value }),
    targets: (value) => countInAnnotation({ targets: value }),
    linked: (value) => list(value).reduce((n, l) => n + countInAnnotation(l), 0),
  },
  target: {
    annotation: (value) => (isRecord(value) ? countInAnnotation(value) : 0),
  },
};

/** The nodes a dropped key of a node, annotation or target took with it. */
function countDropped(
  key: string,
  value: unknown,
  owner: 'node' | 'annotation' | 'target',
): number {
  const count = Object.hasOwn(DROPPED[owner]!, key) ? DROPPED[owner]![key] : undefined;
  return count === undefined ? 0 : count(value);
}

interface NodeWalk {
  readonly nodeSelection: Selection;
  omitted: number;
}

/** Keeps every key of `value` the selection names, with `children` always kept (it is structure) and mapped by `map`. */
function pickStructured(
  value: Json,
  selection: Selection,
  walk: NodeWalk,
  owner: 'node' | 'annotation' | 'target' | 'other',
  structural: Readonly<
    Record<string, (entry: unknown, subselection: Selection) => unknown>
  >,
): Json {
  const result: Json = Object.create(null) as Json;
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'children') {
      result[key] = list(entry).map((c) => pickNode(c, walk));
      continue;
    }
    const chosen = sub(selection, key);
    if (chosen === undefined) {
      if (owner !== 'other') walk.omitted += countDropped(key, entry, owner);
      continue;
    }
    const handle = structural[key];
    result[key] = handle ? handle(entry, chosen) : pick(entry, chosen);
  }
  return result;
}

function pickArgument(arg: Json, selection: Selection, walk: NodeWalk): Json {
  return pickStructured(arg, selection, walk, 'other', {});
}

function pickTarget(target: Json, selection: Selection, walk: NodeWalk): Json {
  return pickStructured(target, selection, walk, 'target', {
    annotation: (a, s) => (isRecord(a) ? pickAnnotation(a, s, walk) : a),
  });
}

function pickAnnotation(annotation: Json, selection: Selection, walk: NodeWalk): Json {
  const each = (
    entry: unknown,
    s: Selection,
    f: (item: Json, s: Selection, w: NodeWalk) => Json,
  ) => list(entry).map((item) => f(item, s, walk));
  return pickStructured(annotation, selection, walk, 'annotation', {
    args: (entry, s) => each(entry, s, pickArgument),
    linked: (entry, s) => each(entry, s, pickAnnotation),
    targets: (entry, s) => each(entry, s, pickTarget),
  });
}

function pickNode(node: Json, walk: NodeWalk): Json {
  return pickStructured(node, walk.nodeSelection, walk, 'node', {
    annotations: (entry, s) => list(entry).map((a) => pickAnnotation(a, s, walk)),
  });
}

/**
 * A node selection for a tree of nodes (`get_code_hints`' `tree`): `selection` applies to the root and to every node
 * below it: under `children`, under a slot argument's `children` (`annotations[].args[].children`) and under an
 * expanded target's `children` (`annotations[].targets[].children`). `children` is structure: wherever a kept object has
 * it the list stays and each node takes the same selection, so a selection written under `children` is not needed and
 * is ignored. `true` keeps the tree whole. `omittedNodes` counts the nodes of the full tree that the selection dropped
 * (its parent's `annotations`, `args`, `targets` or `linked`, or a target's `annotation`, not selected), with their descendants.
 */
export function pickNodeTree(
  tree: Json,
  selection: Selection,
): { tree: Json; omittedNodes: number } {
  if (selection === true) return { tree, omittedNodes: 0 };
  const walk: NodeWalk = { nodeSelection: selection, omitted: 0 };
  return { tree: pickNode(tree, walk), omittedNodes: walk.omitted };
}

/**
 * The keys of the top level `select` names, for the tools that build their answer in parts: a part nobody selected
 * is not built (decision 32). Without `select` every part is wanted.
 */
export function wantedKeys(selection: Selection | undefined): (key: string) => boolean {
  if (selection === undefined || selection === true) return () => true;
  return (key) => Object.hasOwn(selection, key);
}

/**
 * The answer the agent asked for: the parsed `selection` applied to `answer`, with the completeness keys of the top
 * level kept. `undefined` returns the answer as it is.
 */
export function pickSelected(answer: Json, selection: Selection | undefined): Json {
  if (selection === undefined) return answer;
  const result = pick(answer, selection) as Json;
  for (const key of COMPLETENESS_KEYS)
    if (Object.hasOwn(answer, key)) result[key] = answer[key];
  return result;
}

/** `select` validated against `known` and applied to `answer` (for a tool that builds the whole answer first). */
export function applySelect(
  answer: Json,
  select: unknown,
  known: readonly string[],
): Json {
  return pickSelected(
    answer,
    select === undefined ? undefined : parseSelect(select, known),
  );
}

/**
 * `select` for a tool that builds its whole answer: a bad selection is refused before anything is read, then the
 * answer is built and the selection applied to it.
 */
export async function selecting(
  select: unknown,
  known: readonly string[],
  build: () => Promise<Json> | Json,
): Promise<Json> {
  const selection = select === undefined ? undefined : parseSelect(select, known);
  return pickSelected(await build(), selection);
}

/** The top-level keys of each read tool's answer that `select` may name (stage #5441, phase D2, decision 31). */
export const CONTAINER_KEYS: readonly string[] = [
  'ref',
  'mirrorOf',
  'mirrors',
  'name',
  'file',
  'background',
  'resolvedBackground',
  'width',
  'height',
  'locked',
  'drawingMode',
  'effectiveDrawingMode',
  'direction',
  'effectiveDirection',
  'density',
  'classes',
  'effectiveClasses',
  'parent',
  'exists',
  'path',
  'placement',
  'root',
  'perspectives',
  'variants',
  'missingTypes',
  'markingColor',
  'markings',
  'topLevelMarkings',
  'topLevelMarkingsTotal',
];

/** `get_marking`: a marking's keys and an arrow's (`kind`, `from`, `to`, `style`). */
export const MARKING_KEYS: readonly string[] = [
  'kind',
  'ref',
  'id',
  'name',
  'path',
  'container',
  'space',
  'nature',
  'floating',
  'decorative',
  'align',
  'justify',
  'weight',
  'weightFill',
  'span',
  'root',
  'perspectives',
  'rect',
  'order',
  'component',
  'minSize',
  'sizeFields',
  'slots',
  'slot',
  'slotStored',
  'lock',
  'needsReview',
  'created',
  'edited',
  'parent',
  'anchor',
  'anchoredBy',
  'children',
  'childrenTotal',
  'members',
  'from',
  'to',
  'style',
  'platform',
  'layers',
  'typeAccessibility',
  'arrows',
  'linkTree',
  'incompleteAnnotations',
];

export const ANNOTATION_KEYS: readonly string[] = [
  'ref',
  'kind',
  'name',
  'title',
  'layer',
  'marking',
  'owner',
  'parentRole',
  'roleName',
  'linked',
  'linkedByRole',
  'type',
  'values',
  'code',
  'entries',
  'style',
  'overrides',
  'resolved',
  'columns',
  'tags',
  'refs',
  'backlinks',
  'issues',
  'audit',
];

export const TREE_KEYS: readonly string[] = [
  'mirrorOf',
  'container',
  'trees',
  'alias',
  'provisional',
  'preview',
  'warning',
];

/** `list_markings`: `truncated` and `nextOffset` stay whatever is selected. */
export const MARKING_LIST_KEYS: readonly string[] = [
  'project',
  'mirrorOf',
  'total',
  'offset',
  'returned',
  'truncated',
  'nextOffset',
  'markings',
  'warnings',
];

export const FLOW_KEYS: readonly string[] = ['page', 'pages', 'preview'];

/** `select` of the read tools (stage #5441, decision 30): what the answer keeps, shaped like the answer. */
export const selectArg = z
  .record(z.string(), z.unknown())
  .optional()
  .describe(
    'Optional: which parts of the answer to keep, an object shaped like the answer (`true` keeps a key whole; an object keeps only the keys named inside it, for each item of a list; `"*"` selects inside every entry of an object keyed by id). `truncated`, `nextOffset`, `more` and `omitted` always stay. An unknown top-level key or an empty selection is `invalid-arguments` with `known`. See the guide, "Choosing what a read returns".',
  );
