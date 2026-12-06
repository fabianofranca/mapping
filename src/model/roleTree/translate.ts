import { hasEmphasis, type SearchEntry, type SearchLibrary } from '../componentSearch';
import { nodePath } from '../intentTree';
import type { JsonValue } from '../types';
import {
  askedCandidates,
  fitOf,
  givenCandidate,
  orderCandidates,
  placeCandidates,
  queryScores,
  refOf,
  slotsOf,
  type PlaceCandidate,
  type PlacedParent,
  type RoleCandidate,
  type RoleSource,
  type Scope,
} from './candidates';
import type { RoleAsk, RoleEmphasis, RoleNode } from './shape';

// The translation of a role tree (stage #3591, SP4, decisions 21 to 23): node by node from the root down, the
// first candidate that fits is the node's type; with none, the `otherwise` alternatives in order; with still
// none, the node stays unmapped and leaves the tree. Pure and deterministic: nothing is random and no browser
// API is used. The tool (`translate_roles`, SP5) reads the libraries and calls this.

/** A node of the translated tree, with only the keys of the tree format. */
export interface ResultNode {
  readonly type: string;
  readonly values?: Readonly<Record<string, JsonValue>>;
  readonly name?: string;
  readonly slot?: string;
  readonly children?: readonly ResultNode[];
}

export interface RoleTreeResult {
  readonly tree: ResultNode;
  /** How many nodes the tree has. */
  readonly nodes: number;
  /** The path of its root in the input. */
  readonly from: string;
}

/** What a node asked for: the role, kind, emphasis and query, or the type. */
export type RoleWanted = RoleAsk | { readonly type: string };

export interface MappedNode {
  /** The path of the node in the input (`tree.children[2]`). */
  readonly node: string;
  /** The path of the node in the answer (`trees[0].tree.children[1]`). */
  readonly to: string;
  readonly type: string;
  readonly source: RoleSource;
  /** What the node asked for, when an `otherwise` alternative was used. */
  readonly substituteFor?: RoleWanted;
  readonly emphasis?: { readonly asked: RoleEmphasis; readonly applied: boolean };
  readonly alternatives?: readonly { readonly type: string; readonly name: string }[];
}

export type UnmappedReason = 'no-type' | 'no-slot' | 'not-accepted' | 'unknown-type';

export interface UnmappedNode {
  readonly node: string;
  readonly wanted: RoleWanted;
  readonly reason: UnmappedReason;
  readonly candidates: readonly PlaceCandidate[];
  /** The path, in the answer, of the node that received the children; `null` for roots or none. */
  readonly childrenTo: string | null;
}

export interface UsedType {
  readonly type: string;
  readonly name: string;
  readonly fields: readonly {
    readonly key: string;
    readonly type: string;
    readonly required?: true;
    readonly options?: readonly string[];
  }[];
  readonly slots: readonly string[];
}

export interface RoleAnswer {
  readonly trees: readonly RoleTreeResult[];
  readonly mapped: readonly MappedNode[];
  readonly unmapped: readonly UnmappedNode[];
  readonly types: readonly UsedType[];
  readonly counts: {
    readonly nodes: number;
    readonly mapped: number;
    readonly substituted: number;
    readonly given: number;
    readonly unmapped: number;
  };
  readonly libraries: readonly { readonly spec: string; readonly name: string }[];
}

export interface TranslateOptions {
  /** Set id → class id: leaves out the types whose `appliesIn` names the set without the class. */
  readonly containerClasses?: Readonly<Record<string, string>>;
}

/** A node of the answer while it is built: the children are added as they are placed. */
interface Draft {
  type: string;
  values?: Readonly<Record<string, JsonValue>>;
  name?: string;
  slot?: string;
  children?: Draft[];
}

/** A translated node that receives children. */
interface Parent extends PlacedParent {
  readonly draft: Draft;
  /** Its path in the answer. */
  readonly to: string;
}

interface Pick {
  readonly candidate: RoleCandidate;
  readonly slotId: string | undefined;
  readonly slot: string | undefined;
  /** The ask that gave the candidate (absent for a `type`). */
  readonly ask: RoleAsk | undefined;
  readonly others: readonly RoleCandidate[];
}

interface Failure {
  readonly reason: UnmappedReason;
}

interface Run {
  readonly scope: Scope;
  readonly scores: Map<string, ReadonlyMap<string, number>>;
  readonly trees: { draft: Draft; from: string; nodes: number }[];
  readonly mapped: MappedNode[];
  readonly unmapped: UnmappedNode[];
  readonly used: Map<string, UsedType>;
  nodes: number;
}

const MAX_ALTERNATIVES = 2;

/** The role, kind, emphasis and query of a node, only the ones it has. */
function askOf(node: RoleAsk): RoleAsk {
  return {
    ...(node.role === undefined ? {} : { role: node.role }),
    ...(node.kind === undefined ? {} : { kind: node.kind }),
    ...(node.emphasis === undefined ? {} : { emphasis: node.emphasis }),
    ...(node.query === undefined ? {} : { query: node.query }),
  };
}

function wantedOf(node: RoleNode): RoleWanted {
  return node.type === undefined ? askOf(node) : { type: node.type };
}

/** The words a node is searched for when it stays unmapped: its query and the ids of its role and kind. */
function wordsOf(node: RoleNode): string {
  return [node.query, node.role, node.kind, node.type]
    .filter((word): word is string => word !== undefined)
    .join(' ');
}

function scoresOf(run: Run, query: string): ReadonlyMap<string, number> {
  const known = run.scores.get(query);
  if (known !== undefined) return known;
  const scores = queryScores(run.scope.libraries, query);
  run.scores.set(query, scores);
  return scores;
}

/** Steps 1 to 3 for one ask: the candidates, their order and the first that fits. */
function chooseAsked(
  run: Run,
  ask: RoleAsk,
  hasChildren: boolean,
  parent: Parent | undefined,
): Pick | Failure {
  const found = askedCandidates(run.scope, ask, parent?.specId);
  if (found.length === 0) return { reason: 'no-type' };
  const scores = ask.query === undefined ? undefined : scoresOf(run, ask.query);
  const fits = orderCandidates(found, ask, scores).map((candidate) => ({
    candidate,
    fit: fitOf(candidate, hasChildren, parent),
  }));
  const open = fits.filter((f) => f.fit.ok);
  const first = open[0];
  if (first === undefined || !first.fit.ok) {
    return {
      reason: fits.some((f) => !f.fit.ok && f.fit.reason === 'not-accepted')
        ? 'not-accepted'
        : 'no-slot',
    };
  }
  return {
    candidate: first.candidate,
    slotId: first.fit.slotId,
    slot: first.fit.slot,
    ask,
    others: open.slice(1, 1 + MAX_ALTERNATIVES).map((f) => f.candidate),
  };
}

/** A `type` node (or an alternative that is a type): kept when a library has it with a component and it fits. */
function chooseGiven(
  run: Run,
  type: string,
  hasChildren: boolean,
  parent: Parent | undefined,
): Pick | Failure {
  const candidate = givenCandidate(run.scope, type, parent?.specId);
  if (candidate === undefined) return { reason: 'unknown-type' };
  const fit = fitOf(candidate, hasChildren, parent);
  if (!fit.ok) return { reason: fit.reason };
  return { candidate, slotId: fit.slotId, slot: fit.slot, ask: undefined, others: [] };
}

const isPick = (found: Pick | Failure): found is Pick => 'candidate' in found;

/** Steps 1 to 5: the node's own ask, then each alternative of `otherwise` through the same rules. */
function choose(
  run: Run,
  node: RoleNode,
  hasChildren: boolean,
  parent: Parent | undefined,
): { pick: Pick; substitute: boolean } | Failure {
  if (node.type !== undefined) {
    const given = chooseGiven(run, node.type, hasChildren, parent);
    return isPick(given) ? { pick: given, substitute: false } : given;
  }
  const own = chooseAsked(run, askOf(node), hasChildren, parent);
  if (isPick(own)) return { pick: own, substitute: false };
  for (const alternative of node.otherwise ?? []) {
    // A key set to `undefined` is absent, as the shape check reads it.
    const given = 'type' in alternative ? alternative.type : undefined;
    const found =
      given !== undefined
        ? chooseGiven(run, given, hasChildren, parent)
        : chooseAsked(run, askOf(alternative as RoleAsk), hasChildren, parent);
    if (isPick(found)) return { pick: found, substitute: true };
  }
  return own;
}

/** The first option of the wanted level, when the profile's emphasis is by field and has that level. */
function emphasisValues(
  entry: SearchEntry,
  level: RoleEmphasis | undefined,
): Readonly<Record<string, string>> | undefined {
  const { emphasis } = entry.profile;
  if (level === undefined || emphasis === undefined || 'level' in emphasis)
    return undefined;
  const first = emphasis[level][0];
  return first === undefined ? undefined : { [emphasis.field]: first };
}

function draftOf(node: RoleNode, pick: Pick): Draft {
  const values =
    pick.ask === undefined
      ? node.values
      : emphasisValues(pick.candidate.entry, pick.ask.emphasis);
  return {
    type: pick.candidate.ref,
    ...(values === undefined ? {} : { values }),
    ...(node.name === undefined ? {} : { name: node.name }),
    ...(pick.slot === undefined ? {} : { slot: pick.slot }),
  };
}

function usedType(entry: SearchEntry): UsedType {
  return {
    type: refOf(entry),
    name: entry.type.name,
    fields: entry.type.fields.map((field) => ({
      key: field.key,
      type: field.type,
      ...(field.required === true ? { required: true as const } : {}),
      ...(field.type === 'enum' ? { options: [...(field.options ?? [])] } : {}),
    })),
    slots: entry.slotIds,
  };
}

/** The `to` path of the next node placed under `parent`, or of the next root. */
function nextPath(run: Run, parent: Parent | undefined): string {
  return parent === undefined
    ? `trees[${run.trees.length}].tree`
    : `${parent.to}.children[${parent.draft.children?.length ?? 0}]`;
}

function mappedOf(
  node: RoleNode,
  path: string,
  to: string,
  pick: Pick,
  substitute: boolean,
): MappedNode {
  const level = pick.ask?.emphasis;
  const alternatives = pick.others.map((c) => ({ type: c.ref, name: c.entry.type.name }));
  const source: RoleSource = pick.candidate.source;
  return {
    node: path,
    to,
    type: pick.candidate.ref,
    source,
    ...(substitute ? { substituteFor: wantedOf(node) } : {}),
    ...(level === undefined
      ? {}
      : {
          emphasis: {
            asked: level,
            applied: hasEmphasis(pick.candidate.entry.profile, level),
          },
        }),
    ...(alternatives.length === 0 ? {} : { alternatives }),
  };
}

/** Puts the node in the answer: under its parent (counting the slot it takes) or as a new root. */
function attach(
  run: Run,
  draft: Draft,
  parent: Parent | undefined,
  pick: Pick,
  from: string,
): void {
  if (parent === undefined) {
    run.trees.push({ draft, from, nodes: 0 });
    return;
  }
  (parent.draft.children ??= []).push(draft);
  if (pick.slotId !== undefined) {
    parent.counts.set(pick.slotId, (parent.counts.get(pick.slotId) ?? 0) + 1);
  }
}

function place(
  run: Run,
  node: RoleNode,
  path: string,
  chosen: { pick: Pick; substitute: boolean },
  parent: Parent | undefined,
): Parent {
  const { pick, substitute } = chosen;
  const draft = draftOf(node, pick);
  const to = nextPath(run, parent);
  run.mapped.push(mappedOf(node, path, to, pick, substitute));
  attach(run, draft, parent, pick, path);
  if (!run.used.has(pick.candidate.ref)) {
    run.used.set(pick.candidate.ref, usedType(pick.candidate.entry));
  }
  return {
    specId: pick.candidate.entry.specId,
    slots: slotsOf(pick.candidate),
    counts: new Map(),
    draft,
    to,
  };
}

function leave(
  run: Run,
  node: RoleNode,
  path: string,
  failure: Failure,
  parent: Parent | undefined,
): void {
  const hasChildren = (node.children?.length ?? 0) > 0;
  run.unmapped.push({
    node: path,
    wanted: wantedOf(node),
    reason: failure.reason,
    candidates: placeCandidates(run.scope, wordsOf(node), hasChildren, parent),
    childrenTo: hasChildren && parent !== undefined ? parent.to : null,
  });
}

function visit(run: Run, node: RoleNode, path: string, parent: Parent | undefined): void {
  run.nodes++;
  const children = node.children ?? [];
  const chosen = choose(run, node, children.length > 0, parent);
  const next = 'pick' in chosen ? place(run, node, path, chosen, parent) : parent;
  if (!('pick' in chosen)) leave(run, node, path, chosen, parent);
  children.forEach((child, i) => visit(run, child, nodePath(path, i), next));
}

function countNodes(draft: Draft): number {
  return (draft.children ?? []).reduce((sum, child) => sum + countNodes(child), 1);
}

function answerOf(run: Run): RoleAnswer {
  const mapped = run.mapped;
  return {
    trees: run.trees.map((t) => ({
      tree: t.draft,
      nodes: countNodes(t.draft),
      from: t.from,
    })),
    mapped,
    unmapped: run.unmapped,
    types: [...run.used.values()],
    counts: {
      nodes: run.nodes,
      mapped: mapped.length,
      substituted: mapped.filter((m) => m.substituteFor !== undefined).length,
      given: mapped.filter((m) => m.source === 'given').length,
      unmapped: run.unmapped.length,
    },
    libraries: run.scope.libraries.map((l) => ({ spec: l.spec.id, name: l.spec.name })),
  };
}

/**
 * Translates a role tree (already checked by `checkRoleTree`) into the types of the libraries in scope, in the
 * applied order. The answer holds the translated trees (valid input of `create_tree`), what was mapped and how,
 * what stayed unmapped and why, the types used and the counts.
 */
export function translateRoles(
  tree: RoleNode,
  libraries: readonly SearchLibrary[],
  options: TranslateOptions = {},
): RoleAnswer {
  const run: Run = {
    scope: { libraries, classes: options.containerClasses },
    scores: new Map(),
    trees: [],
    mapped: [],
    unmapped: [],
    used: new Map(),
    nodes: 0,
  };
  visit(run, tree, 'tree', undefined);
  return answerOf(run);
}
