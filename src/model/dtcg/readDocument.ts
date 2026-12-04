// A DTCG document as a flat list of tokens (decisions 10 and 11 of #3088): the groups walked, `$type`
// inherited, `$root` named by its group, `$extends` followed (a group's own tokens win, a cycle is dropped) and
// each value converted or dropped with its fixed reason. Pure, no browser or Node API.

import {
  convertToken,
  referenceSegments,
  type Converted,
  type ConvertContext,
} from './convert';

type Json = Record<string, unknown>;

/** What a document leaves out: the path (`color.brand.wide`) and the fixed reason. */
export interface DroppedToken {
  readonly path: string;
  readonly reason: string;
}

/** What the reader ignores and counts. */
export interface IgnoredCounts {
  readonly $extensions: number;
  readonly $deprecated: number;
  readonly groupDescriptions: number;
}

/** One token of one document: converted (`value`) or dropped (`reason`). */
export interface TokenInstance {
  /** The DTCG path, `color.brand.primary`; a `$root` has the path of its group. */
  readonly path: string;
  readonly segments: readonly string[];
  /** The key the name is made from (a `$root` has the key of its group). */
  readonly key: string;
  readonly description: string | undefined;
  readonly value: Converted | undefined;
  /** Set when the value is dropped (it is also in `dropped`). */
  readonly reason: string | undefined;
}

export type ReadResult =
  | {
      readonly ok: true;
      readonly tokens: readonly TokenInstance[];
      readonly dropped: readonly DroppedToken[];
      readonly notes: readonly { path: string; note: string }[];
      readonly ignored: IgnoredCounts;
    }
  | { readonly ok: false; readonly path: string; readonly message: string };

/** A problem that makes the whole document invalid. */
class DtcgProblem extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(message);
  }
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isToken = (node: unknown): node is Json => isObject(node) && '$value' in node;

// ---- structure -------------------------------------------------------------------------------------

interface TokenNode {
  readonly kind: 'token';
  readonly raw: Json;
  readonly type: string | undefined;
}

interface GroupNode {
  readonly kind: 'group';
  readonly members: Map<string, GroupNode | TokenNode>;
}

interface Env {
  readonly root: Json;
  dropped: DroppedToken[];
}

const dotted = (segments: readonly string[]): string => segments.join('.');

/** Is the object a group with nothing in it but a `$type` (a token that lost its `$value`)? */
function lostValue(node: Json): boolean {
  const keys = Object.keys(node);
  return (
    typeof node.$type === 'string' &&
    keys.every((key) => key === '$type' || key === '$description')
  );
}

/** The group or token a member is; an invalid member is the document's problem. */
function memberKind(member: unknown, path: readonly string[]): 'token' | 'group' {
  if (!isObject(member)) throw new DtcgProblem(dotted(path), 'is not a token or a group');
  if (isToken(member)) return 'token';
  if (lostValue(member)) throw new DtcgProblem(dotted(path), 'is a token with no $value');
  return 'group';
}

const typeOf = (node: Json, inherited: string | undefined): string | undefined =>
  typeof node.$type === 'string' ? node.$type : inherited;

function tokenNode(raw: Json, inherited: string | undefined): TokenNode {
  return { kind: 'token', raw, type: typeOf(raw, inherited) };
}

/** The raw node at the segments of a path, from the root; none when a step is missing. */
function nodeAt(root: Json, segments: readonly string[]): Json | undefined {
  let node: unknown = root;
  for (const segment of segments) {
    node = isObject(node) && !isToken(node) ? node[segment] : undefined;
  }
  return isObject(node) && !isToken(node) ? node : undefined;
}

/** The `$type` a group gets from its ancestors and its own `$type`. */
function typeAt(root: Json, segments: readonly string[]): string | undefined {
  let type = typeOf(root, undefined);
  let node: Json = root;
  for (const segment of segments) {
    const next = node[segment];
    if (!isObject(next)) return type;
    node = next;
    type = typeOf(node, type);
  }
  return type;
}

/** The members a group writes itself (`$root` included), each as a token or a resolved group. */
function ownMembers(
  raw: Json,
  path: readonly string[],
  type: string | undefined,
  chain: readonly string[],
  env: Env,
): Map<string, GroupNode | TokenNode> {
  const members = new Map<string, GroupNode | TokenNode>();
  for (const [key, member] of Object.entries(raw)) {
    if (key === '$root') {
      if (!isToken(member))
        throw new DtcgProblem(dotted(path), 'has a $root with no $value');
      members.set(key, tokenNode(member, type));
    } else if (!key.startsWith('$')) {
      const at = [...path, key];
      members.set(
        key,
        memberKind(member, at) === 'token'
          ? tokenNode(member as Json, type)
          : resolveGroup(member as Json, at, type, chain, env),
      );
    }
  }
  return members;
}

/** The members of `base` with `own` over them: a group on both sides merges, anything else is the own one. */
function mergeMembers(
  base: Map<string, GroupNode | TokenNode>,
  own: Map<string, GroupNode | TokenNode>,
): Map<string, GroupNode | TokenNode> {
  const merged = new Map(base);
  for (const [key, member] of own) {
    const before = merged.get(key);
    merged.set(
      key,
      before?.kind === 'group' && member.kind === 'group'
        ? { kind: 'group', members: mergeMembers(before.members, member.members) }
        : member,
    );
  }
  return merged;
}

/** The group `$extends` names, resolved; `undefined` when there is none or it is dropped (and reported). */
function extendedGroup(
  raw: Json,
  path: readonly string[],
  chain: readonly string[],
  env: Env,
): GroupNode | undefined {
  if (raw.$extends === undefined) return undefined;
  const drop = (reason: string): undefined => {
    // A group is resolved once in the walk and again for each group that extends it: report it once.
    const at = dotted(path);
    if (!env.dropped.some((d) => d.path === at && d.reason === reason)) {
      env.dropped.push({ path: at, reason });
    }
    return undefined;
  };
  const target = referenceSegments(raw.$extends);
  const node = target === undefined ? undefined : nodeAt(env.root, target);
  if (target === undefined || node === undefined)
    return drop('the $extends does not point to a group');
  const here = [...chain, dotted(path)];
  // A group that extends one of its own ancestors contains itself; one met again while it is resolved is a loop.
  const ownAncestor = target.every((segment, index) => segment === path[index]);
  if (ownAncestor || chain.includes(dotted(path)) || here.includes(dotted(target)))
    return drop('$extends makes a cycle');
  return resolveGroup(node, target, typeAt(env.root, target), here, env);
}

/** A group with its `$extends` followed and its own members over the extended ones. */
function resolveGroup(
  raw: Json,
  path: readonly string[],
  inherited: string | undefined,
  chain: readonly string[],
  env: Env,
): GroupNode {
  const members = ownMembers(raw, path, typeOf(raw, inherited), chain, env);
  const base = extendedGroup(raw, path, chain, env);
  return {
    kind: 'group',
    members: base === undefined ? members : mergeMembers(base.members, members),
  };
}

// ---- tokens ----------------------------------------------------------------------------------------

interface Collected {
  tokens: TokenInstance[];
  notes: { path: string; note: string }[];
}

function instanceOf(
  node: TokenNode,
  segments: readonly string[],
  env: Env,
  out: Collected,
): TokenInstance {
  const path = dotted(segments);
  const ctx: ConvertContext = {
    drop: (sub, reason) => env.dropped.push({ path: `${path}.${sub}`, reason }),
    note: (note) => out.notes.push({ path, note }),
  };
  const outcome = convertToken(node.type, node.raw.$value, ctx);
  if (!outcome.ok) env.dropped.push({ path, reason: outcome.reason });
  return {
    path,
    segments,
    key: segments[segments.length - 1] ?? '',
    description:
      typeof node.raw.$description === 'string' ? node.raw.$description : undefined,
    value: outcome.ok ? outcome.value : undefined,
    reason: outcome.ok ? undefined : outcome.reason,
  };
}

/** The tokens of a group in document order; a `$root` takes the path of its group. */
function flatten(
  group: GroupNode,
  path: readonly string[],
  env: Env,
  out: Collected,
): void {
  for (const [key, member] of group.members) {
    const at = key === '$root' ? path : [...path, key];
    if (member.kind === 'group') flatten(member, at, env, out);
    else if (at.length === 0)
      env.dropped.push({
        path: '$root',
        reason: 'a $root outside any group has no name',
      });
    else out.tokens.push(instanceOf(member, at, env, out));
  }
}

// ---- what is ignored ---------------------------------------------------------------------------------

/** Counts `$extensions`, `$deprecated` and the descriptions of groups, in the groups and tokens (not in values). */
function countIgnored(
  node: Json,
  counts: { -readonly [K in keyof IgnoredCounts]: number },
): void {
  if ('$extensions' in node) counts.$extensions += 1;
  if ('$deprecated' in node) counts.$deprecated += 1;
  if ('$value' in node) return;
  if (typeof node.$description === 'string') counts.groupDescriptions += 1;
  for (const [key, member] of Object.entries(node)) {
    if ((key === '$root' || !key.startsWith('$')) && isObject(member))
      countIgnored(member, counts);
  }
}

/** The tokens of a DTCG document, or the path and message of the first problem that makes it invalid. */
export function readDocument(content: unknown): ReadResult {
  if (!isObject(content) || isToken(content)) {
    return {
      ok: false,
      path: '',
      message: 'the document is not a DTCG object (a group of tokens)',
    };
  }
  const env: Env = { root: content, dropped: [] };
  const out: Collected = { tokens: [], notes: [] };
  try {
    flatten(resolveGroup(content, [], undefined, [], env), [], env, out);
  } catch (error) {
    if (error instanceof DtcgProblem)
      return { ok: false, path: error.path, message: `${error.path} ${error.message}` };
    throw error;
  }
  const ignored = { $extensions: 0, $deprecated: 0, groupDescriptions: 0 };
  countIgnored(content, ignored);
  return {
    ok: true,
    tokens: out.tokens,
    dropped: env.dropped,
    notes: out.notes,
    ignored,
  };
}
