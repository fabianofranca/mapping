import { isRecord } from '../isRecord';
import { MAX_TREE_PROBLEMS, ROOT_PATH, limitProblems, nodePath } from '../intentTree';
import { MAX_QUERY_CHARS } from '../componentSearch/query';
import { ACCESSIBILITY_ROLES, type AccessibilityRole } from '../specAccessibility';
import type { JsonValue } from '../types';
import { VOCABULARY } from '../vocabulary';

// The role tree (stage #3591, SP4, decisions 20 and 24): the input of `translate_roles`, a tree whose nodes
// say what each part is, not which type draws it. This module holds the node types, the check of the shape
// (every problem at once, by node path, in pre-order) and the lists the check reads. Pure: no library, no
// project and no browser API.

/** The levels of emphasis a node can ask for. */
export const EMPHASIS_LEVELS = ['high', 'medium', 'low'] as const;
export type RoleEmphasis = (typeof EMPHASIS_LEVELS)[number];

/** The accessibility roles a node can ask for: the roles of the vocabulary, without `none`. */
export const ROLE_TREE_ROLES: readonly Exclude<AccessibilityRole, 'none'>[] =
  ACCESSIBILITY_ROLES.filter(
    (role): role is Exclude<AccessibilityRole, 'none'> => role !== 'none',
  );

/** The component kinds a node can ask for: the ids of the vocabulary's component groups. */
export const ROLE_TREE_KINDS: readonly string[] = VOCABULARY.filter(
  (group) => group.kind === 'component',
).map((group) => group.id);

/** What a node asks for, besides a type: the keys that pick the candidates and order them. */
export interface RoleAsk {
  readonly role?: Exclude<AccessibilityRole, 'none'>;
  readonly kind?: string;
  readonly emphasis?: RoleEmphasis;
  readonly query?: string;
}

/** An alternative of `otherwise`: what to use when no type fits the node. */
export type RoleAlternative = RoleAsk | { readonly type: string };

/** A node of a role tree, as the check keeps it. */
export interface RoleNode extends RoleAsk {
  readonly type?: string;
  readonly values?: Readonly<Record<string, JsonValue>>;
  readonly name?: string;
  readonly otherwise?: readonly RoleAlternative[];
  readonly children?: readonly RoleNode[];
}

/** One problem of a role tree, at the path of its node. */
export interface RoleProblem {
  readonly node: string;
  readonly message: string;
}

export type RoleShape =
  | { readonly ok: true; readonly tree: RoleNode; readonly nodes: number }
  | {
      readonly ok: false;
      /** At most `MAX_TREE_PROBLEMS`, in pre-order. */
      readonly problems: readonly RoleProblem[];
      /** How many problems the cap left out. */
      readonly omitted: number;
    };

const NODE_KEYS = new Set([
  'type',
  'values',
  'name',
  'children',
  'role',
  'kind',
  'emphasis',
  'query',
  'otherwise',
]);
const ALTERNATIVE_EXTRAS = ['children', 'otherwise', 'name'] as const;
/** The keys of an alternative, and the ones of a node it has a message for. */
const ALTERNATIVE_KEYS = new Set<string>([
  'type',
  'role',
  'kind',
  'emphasis',
  'query',
  ...ALTERNATIVE_EXTRAS,
]);
const TYPE_EXCLUDES = ['role', 'kind', 'emphasis', 'query', 'otherwise'] as const;
const MAX_ALTERNATIVES = 3;

const GEOMETRY_MESSAGE = 'a role tree carries no geometry';
/** The keys that have their own message instead of "unknown property". */
const KEY_MESSAGES: Readonly<Record<string, string>> = {
  rect: GEOMETRY_MESSAGE,
  at: GEOMETRY_MESSAGE,
  width: GEOMETRY_MESSAGE,
  height: GEOMETRY_MESSAGE,
  slot: 'a role tree names no slot: the translation places each child',
  as: 'a role tree carries no alias',
  annotationAs: 'a role tree carries no alias',
};

type Obj = Readonly<Record<string, unknown>>;

/** The keys the node has: one set to `undefined` is no key (JSON cannot carry it). */
const keysOf = (node: Obj): string[] =>
  Object.keys(node).filter((key) => node[key] !== undefined);

const has = (node: Obj, key: string): boolean => node[key] !== undefined;

function shown(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value));
}

function unknownKeys(
  path: string,
  node: Obj,
  allowed: ReadonlySet<string>,
): RoleProblem[] {
  const found: RoleProblem[] = [];
  const plain: string[] = [];
  for (const key of keysOf(node)) {
    if (allowed.has(key)) continue;
    const special = Object.hasOwn(KEY_MESSAGES, key) ? KEY_MESSAGES[key] : undefined;
    if (special === undefined) plain.push(key);
    else if (!found.some((p) => p.message === special)) {
      found.push({ node: path, message: special });
    }
  }
  if (plain.length > 0) {
    found.push({ node: path, message: `unknown property: ${plain.join(', ')}` });
  }
  return found;
}

function roleProblem(path: string, node: Obj): RoleProblem[] {
  if (!has(node, 'role')) return [];
  const role = node.role;
  const known = ROLE_TREE_ROLES.some((r) => r === role);
  return known ? [] : [{ node: path, message: `unknown role "${shown(role)}"` }];
}

function kindProblem(path: string, node: Obj): RoleProblem[] {
  if (!has(node, 'kind')) return [];
  const kind = node.kind;
  const known = ROLE_TREE_KINDS.some((k) => k === kind);
  return known ? [] : [{ node: path, message: `unknown kind "${shown(kind)}"` }];
}

function emphasisProblem(path: string, node: Obj): RoleProblem[] {
  if (!has(node, 'emphasis')) return [];
  const known = EMPHASIS_LEVELS.some((level) => level === node.emphasis);
  return known ? [] : [{ node: path, message: 'must be "high", "medium" or "low"' }];
}

function queryProblem(path: string, node: Obj): RoleProblem[] {
  if (!has(node, 'query')) return [];
  const query = node.query;
  if (typeof query !== 'string') return [{ node: path, message: 'must be text' }];
  if (query.trim() === '') return [{ node: path, message: 'cannot be empty' }];
  if (query.length > MAX_QUERY_CHARS) {
    return [{ node: path, message: `at most ${MAX_QUERY_CHARS} characters` }];
  }
  return [];
}

function typeProblems(path: string, node: Obj): RoleProblem[] {
  if (!has(node, 'type')) return [];
  const found: RoleProblem[] = [];
  if (typeof node.type !== 'string' || node.type === '') {
    found.push({ node: path, message: '"type" must be a text' });
  }
  const excluded = TYPE_EXCLUDES.filter((key) => has(node, key));
  if (excluded.length > 0) {
    found.push({
      node: path,
      message: `"type" excludes ${excluded.map((key) => `"${key}"`).join(', ')}`,
    });
  }
  return found;
}

/** The problems of the keys that say what the node is: `type`, `role`, `kind`, `emphasis` and `query`. */
function askProblems(path: string, node: Obj): RoleProblem[] {
  const found = [
    ...typeProblems(path, node),
    ...roleProblem(path, node),
    ...kindProblem(path, node),
    ...emphasisProblem(path, node),
    ...queryProblem(path, node),
  ];
  if (!has(node, 'type') && !has(node, 'role') && !has(node, 'kind')) {
    found.unshift({ node: path, message: 'needs "type", "role" or "kind"' });
  }
  return found;
}

function valuesProblems(path: string, node: Obj): RoleProblem[] {
  if (!has(node, 'values')) return [];
  if (!has(node, 'type')) {
    return [
      {
        node: path,
        message:
          '"values" only on a node with "type": fill the content in the translated tree',
      },
    ];
  }
  return isRecord(node.values)
    ? []
    : [{ node: path, message: '"values" must be an object' }];
}

function plainProblems(path: string, node: Obj): RoleProblem[] {
  const found: RoleProblem[] = [];
  if (has(node, 'name') && typeof node.name !== 'string') {
    found.push({ node: path, message: 'must be text' });
  }
  if (has(node, 'children') && !Array.isArray(node.children)) {
    found.push({ node: path, message: 'must be a list' });
  }
  return found;
}

const alternativePath = (path: string, index: number): string =>
  `${path}.otherwise[${index}]`;

/** The problems of one alternative of `otherwise`. */
function alternativeProblems(path: string, value: unknown): RoleProblem[] {
  if (!isRecord(value)) return [{ node: path, message: 'must be an object' }];
  const found = [
    ...unknownKeys(path, value, ALTERNATIVE_KEYS),
    ...askProblems(path, value),
  ];
  if (ALTERNATIVE_EXTRAS.some((key) => has(value, key))) {
    found.push({
      node: path,
      message: 'an alternative has no "children", "otherwise" or "name"',
    });
  }
  return found;
}

function otherwiseProblems(path: string, node: Obj): RoleProblem[] {
  if (!has(node, 'otherwise')) return [];
  const list = node.otherwise;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_ALTERNATIVES) {
    return [{ node: path, message: 'must be a list of 1 to 3 alternatives' }];
  }
  return list.flatMap((item, i) => alternativeProblems(alternativePath(path, i), item));
}

/** The problems of one node's own keys, its alternatives included (not its children). */
function ownProblems(path: string, node: Obj): RoleProblem[] {
  return [
    ...unknownKeys(path, node, NODE_KEYS),
    ...askProblems(path, node),
    ...valuesProblems(path, node),
    ...plainProblems(path, node),
    ...otherwiseProblems(path, node),
  ];
}

/** Counts the nodes and gathers every problem, in pre-order. The depth is already within the limit. */
function walk(value: unknown, path: string, found: RoleProblem[]): number {
  if (!isRecord(value)) {
    found.push({ node: path, message: 'must be an object' });
    return 0;
  }
  found.push(...ownProblems(path, value));
  const children = Array.isArray(value.children) ? (value.children as unknown[]) : [];
  return children.reduce<number>(
    (count, child, i) => count + walk(child, nodePath(path, i), found),
    1,
  );
}

/**
 * Checks the shape of a role tree: every problem at once, each with the path of its node (`tree`,
 * `tree.children[1]`, `tree.children[1].otherwise[0]`), in pre-order and capped at `MAX_TREE_PROBLEMS` with the
 * count of the rest. A tree over the limits of the tree format (1,000 nodes, 32 levels) gives the limit's
 * problem alone. A valid tree comes back as it is.
 */
export function checkRoleTree(input: unknown): RoleShape {
  const limits = limitProblems(input);
  const found: RoleProblem[] = limits.map((p) => ({
    node: ROOT_PATH,
    message: p.message,
  }));
  const nodes = limits.length > 0 ? 0 : walk(input, ROOT_PATH, found);
  if (found.length === 0) return { ok: true, tree: input as RoleNode, nodes };
  return {
    ok: false,
    problems: found.slice(0, MAX_TREE_PROBLEMS),
    omitted: Math.max(0, found.length - MAX_TREE_PROBLEMS),
  };
}
