import { CONTAINER_CLASS_ID_RE } from './containerClasses';
import {
  capProblems,
  scanIntentTree,
  type IntentNode,
  type TreeNode,
} from './intentTree';
import { isRecord } from './isRecord';
import { templateMessage, type ModelMessageTemplateCode } from './messages';

// The pattern file (`formatVersion` 32, stage #3591, SP2; decision 12): `{ "tree": <node>, "states"?: [...] }`,
// a screen of the library's own types with example values and no geometry. It has no version of its own:
// its shape belongs to the specialization's `formatVersion`. This module reads and checks the shape (level 1
// of `validateLibrary`); the node shape is the intent tree's (`intentTree.ts`) and the checks that need the
// types, the fields and the slots are `libraryPatterns.ts`. Pure: no browser API, read by the MCP too.

/** The most states a pattern file lists. */
export const MAX_PATTERN_STATES = 12;

/** A state of a screen: another tree of the same screen (empty, loading, error…). */
export interface PatternState {
  readonly id: string;
  readonly name?: string;
  readonly tree: IntentNode;
}

/** A pattern file that has no problem. */
export interface PatternFile {
  readonly tree: IntentNode;
  /** Empty when the file has no `states`. */
  readonly states: readonly PatternState[];
}

type Params = Readonly<Record<string, string | number>>;

/** One problem of a pattern file: its path inside the file (`''` for the file itself) and its text. */
export interface PatternIssue {
  readonly path: string;
  readonly message: string;
  /** Present for a catalog text (the interface translates it); the tree check's own texts have none. */
  readonly code?: ModelMessageTemplateCode;
  readonly params?: Params;
}

/** A tree of the file as the shape check read it: its path (`tree`, `states[0].tree`) and its object nodes. */
export interface PatternTree {
  readonly path: string;
  readonly nodes: readonly TreeNode[];
}

export interface PatternRead {
  /** Every problem of the shape, in file order. */
  readonly problems: readonly PatternIssue[];
  /** The trees the file has, in file order, even when the file has problems (the node checks run on them). */
  readonly trees: readonly PatternTree[];
  /** The file, only when it has no problem. */
  readonly file: PatternFile | null;
}

function issue(
  path: string,
  code: ModelMessageTemplateCode,
  params: Params = {},
): PatternIssue {
  return { path, message: templateMessage(code, params).text, code, params };
}

const quoted = (keys: readonly string[]): string => keys.map((k) => `"${k}"`).join(', ');

/** The unknown-key problem of an object, if it has any key outside `known`. */
function unknownKeys(
  value: Readonly<Record<string, unknown>>,
  known: readonly string[],
  path: string,
): PatternIssue[] {
  const unknown = Object.keys(value).filter((key) => !known.includes(key));
  return unknown.length === 0
    ? []
    : [issue(path, 'spec.unknownKeys', { keys: quoted(unknown) })];
}

const dot = (path: string, key: string): string => (path === '' ? key : `${path}.${key}`);

/** A tree of the file: the node shape and the limits (the intent tree's) and an alias at its key. */
function checkTree(
  tree: unknown,
  path: string,
  problems: PatternIssue[],
  trees: PatternTree[],
): void {
  const scan = scanIntentTree(tree, path);
  for (const found of capProblems(scan.problems).problems) {
    problems.push({
      path: found.node ?? path,
      message: found.message,
    });
  }
  for (const node of scan.nodes) {
    for (const key of ['as', 'annotationAs'] as const) {
      if (node[key] !== undefined) {
        problems.push(issue(dot(node.path, key), 'library.patternNoAlias'));
      }
    }
  }
  trees.push({ path, nodes: scan.nodes });
}

/** `id` of a state: required, `[a-z0-9-]+`, unique in the file. */
function checkStateId(
  state: Readonly<Record<string, unknown>>,
  path: string,
  seen: Set<string>,
): PatternIssue[] {
  const at = dot(path, 'id');
  const { id } = state;
  if (id === undefined) return [issue(at, 'spec.required')];
  if (typeof id !== 'string') return [issue(at, 'spec.mustBeText')];
  if (!CONTAINER_CLASS_ID_RE.test(id)) return [issue(at, 'spec.containerClassIdInvalid')];
  const repeated = seen.has(id);
  seen.add(id);
  return repeated ? [issue(at, 'spec.idRepeated', { id })] : [];
}

/** `name` of a state: a text that is not empty. */
function checkStateName(
  state: Readonly<Record<string, unknown>>,
  path: string,
): PatternIssue[] {
  const at = dot(path, 'name');
  if (state.name === undefined) return [];
  if (typeof state.name !== 'string') return [issue(at, 'spec.mustBeText')];
  return state.name.trim() === '' ? [issue(at, 'spec.notEmpty')] : [];
}

function checkState(
  state: unknown,
  path: string,
  seen: Set<string>,
  problems: PatternIssue[],
  trees: PatternTree[],
): void {
  if (!isRecord(state)) {
    problems.push(issue(path, 'spec.mustBeObject'));
    return;
  }
  problems.push(
    ...unknownKeys(state, ['id', 'name', 'tree'], path),
    ...checkStateId(state, path, seen),
    ...checkStateName(state, path),
  );
  if (state.tree === undefined) problems.push(issue(dot(path, 'tree'), 'spec.required'));
  else checkTree(state.tree, dot(path, 'tree'), problems, trees);
}

function checkStates(
  states: unknown,
  problems: PatternIssue[],
  trees: PatternTree[],
): void {
  if (!Array.isArray(states)) {
    problems.push(issue('states', 'library.patternStatesShape'));
    return;
  }
  if (states.length === 0) {
    problems.push(issue('states', 'spec.acceptsAnnotationsEmpty'));
    return;
  }
  if (states.length > MAX_PATTERN_STATES) {
    problems.push(
      issue('states', 'library.patternStatesMax', { max: MAX_PATTERN_STATES }),
    );
  }
  const seen = new Set<string>();
  states.forEach((state: unknown, i) =>
    checkState(state, `states[${i}]`, seen, problems, trees),
  );
}

/**
 * Reads the shape of a pattern file already parsed as JSON: the root and its keys, the `states` and each tree
 * with the intent tree's node check. Every problem comes out at once. `file` is set only without problems.
 */
export function parsePatternFile(json: unknown): PatternRead {
  if (!isRecord(json)) {
    return { problems: [issue('', 'spec.mustBeObject')], trees: [], file: null };
  }
  const problems: PatternIssue[] = unknownKeys(json, ['tree', 'states'], '');
  const trees: PatternTree[] = [];
  if (json.tree === undefined) problems.push(issue('tree', 'spec.required'));
  else checkTree(json.tree, 'tree', problems, trees);
  if (json.states !== undefined) checkStates(json.states, problems, trees);
  if (problems.length > 0) return { problems, trees, file: null };
  // Without a problem the shape is the file's: the tree check read every node of it.
  const states = (json.states ?? []) as unknown as readonly PatternState[];
  return { problems, trees, file: { tree: json.tree as unknown as IntentNode, states } };
}

function detailOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `parsePatternFile` of the file's text: text that is not JSON gives `invalid JSON: <detail>` at the file. */
export function readPatternFile(text: string): PatternRead {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return {
      problems: [issue('', 'library.invalidJson', { detail: detailOf(error) })],
      trees: [],
      file: null,
    };
  }
  return parsePatternFile(json);
}
