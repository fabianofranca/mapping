import {
  createBatchMarking,
  updateBatchMarking,
  type UpdateMarkingArgs,
} from './batchMarkings';
import {
  createdTreeNode,
  defineAliases,
  inNodeOrder,
  nodeProblemsOf,
  problemAt,
  problemOf,
  type CreatedTreeNode,
  type Resolved,
  type TreeContext,
  type TreeStep,
} from './batchTree';
import { markingComponent, type MarkingComponent } from './componentCatalog';
import { bornValues, slotAssignment } from './componentMarkings';
import { slotForPlacement } from './components/slots';
import {
  capProblems,
  ROOT_PATH,
  scanIntentTree,
  type TreeNode,
  type TreeProblem,
} from './intentTree';
import { isEmptyTreeField, readTrees, rowCellsOf, stableJson } from './intentTreeRead';
import { isRecord } from './isRecord';
import { removeMarking, reorderMarking } from './markings';
import { materializedIds } from './nature';
import { projectIndex } from './projectIndex';
import type { SpecColumn, SpecField } from './spec';
import { typeSlots } from './specSlots';
import { resolvedPlain } from './styleResolve';
import type { AnnotationTypeRef, JsonValue, Marking, Project } from './types';

// The tree update (`docs/TREE-FORMAT.md`, "Updating a tree", decisions 9 to 18 of #3609): an edited intent tree
// applied to the subtree it was read from, node by node. A node with `ref` updates that instance (its values,
// name, parent, slot and place), a node without one creates a new instance as `create_tree` does, and a member of
// the subtree that no node cites is removed with its descendants. Like the creation, two passes: the first lists
// every problem by node and changes nothing; the second goes through the model's own operations
// (`createBatchMarking`, `updateBatchMarking`, `reorderMarking`, `removeMarking`), so every rule (the settle, the
// slots, the stored parent) is the one the single operations apply and no geometry is computed here. Pure.

/** The arguments of the operation: the root of the subtree and the edited tree, as it came (checked, not trusted). */
export interface UpdateTreeArgs {
  /** The root of the subtree to update: a materialized marking, in any form the caller's references take. */
  readonly marking: string;
  readonly tree: unknown;
}

/** An instance a node updated: what changed (`values.<key>`, `name`, `slot`, `parent`, `position`). */
export interface UpdatedTreeNode {
  /** The node path: `tree.children[1]`. */
  readonly node: string;
  readonly markingId: string;
  readonly annotationId: string;
  readonly changed: readonly string[];
}

/** A member nobody cites, removed with what it held (the topmost one of each removed branch). */
export interface RemovedTreeMember {
  readonly markingId: string;
  readonly name: string | null;
  readonly typeRef: AnnotationTypeRef | null;
  /** What went with it: every marking below it, except the ones a node moved out. */
  readonly descendants: number;
  /** How many of those the tree does not carry (observation markings, children outside a slot, their subtrees). */
  readonly omitted: number;
}

export type TreeUpdateOutcome =
  | {
      readonly ok: true;
      readonly project: Project;
      /** The nodes without `ref`, created as `create_tree` creates them. */
      readonly created: readonly CreatedTreeNode[];
      /** The matched nodes that changed something, in the order of the nodes. */
      readonly updated: readonly UpdatedTreeNode[];
      readonly removed: readonly RemovedTreeMember[];
      /** The matched nodes that changed nothing. */
      readonly unchanged: number;
    }
  | {
      readonly ok: false;
      /** The project given, untouched. */
      readonly project: Project;
      readonly problems: readonly TreeProblem[];
      readonly omitted: number;
    };

type Values = Record<string, JsonValue>;

// ---------------------------------------------------------------------------
// The first pass

/** What the first pass found about the subtree: its members as the walk of `get_tree` reads them. */
interface Subtree {
  readonly rootId: string;
  /** The members in pre-order. */
  readonly members: readonly string[];
  /** Each member's parent among the members (`null` for the root). */
  readonly parentOf: ReadonlyMap<string, string | null>;
}

interface Checked {
  readonly nodes: readonly TreeNode[];
  readonly problems: readonly TreeProblem[];
  readonly omitted: number;
  /** The member each node updates (`null`: a new instance). Only meaningful without problems. */
  readonly matched: readonly (string | null)[];
  readonly resolved: readonly (Resolved | null)[];
  readonly subtree: Subtree | null;
}

function emptyPlan(
  problems: readonly TreeProblem[],
  nodes: readonly TreeNode[] = [],
): Checked {
  return { nodes, ...capProblems(problems), matched: [], resolved: [], subtree: null };
}

/** The id a reference names, or the problem at `node` (a reference the caller refuses, or no such marking). */
function resolveRef(
  ctx: TreeContext,
  p: Project,
  node: string | undefined,
  ref: string,
): { id: string } | { problem: TreeProblem } {
  let id: string;
  try {
    id = ctx.refs.marking(ref);
  } catch (error) {
    return { problem: problemOf(ctx, node, error) };
  }
  if (projectIndex(p).markings.has(id)) return { id };
  return { problem: problemAt(node, 'not-found', `no marking ${ref}`, { ref }) };
}

const readContext = (ctx: TreeContext) => ({
  catalog: ctx.catalog,
  measurer: ctx.measurer,
  annotationRef: (annotationId: string) => annotationId,
});

/** The subtree of the root marking, or the problem of the operation's own `marking` (no node). */
function readSubtree(
  ctx: TreeContext,
  p: Project,
  marking: unknown,
): { subtree: Subtree } | { problem: TreeProblem } {
  if (typeof marking !== 'string' || marking === '') {
    return {
      problem: problemAt(
        undefined,
        'invalid-arguments',
        '`marking` is the root of the subtree to update: a marking reference',
      ),
    };
  }
  const found = resolveRef(ctx, p, undefined, marking);
  if ('problem' in found) return found;
  const [entry] = readTrees(p, readContext(ctx), { kind: 'marking', id: found.id });
  if (entry === undefined || !materializedIds(p).has(found.id)) {
    return {
      problem: problemAt(
        undefined,
        'invalid-arguments',
        `${marking} is not a component instance in a container: update_tree takes a materialized marking (get_tree of an observation marking lists the roots inside it)`,
        { marking },
      ),
    };
  }
  const members = Object.values(entry.paths);
  const { markings } = projectIndex(p);
  const parentOf = new Map(
    members.map((id) => [
      id,
      id === found.id ? null : (markings.get(id)?.parentId ?? null),
    ]),
  );
  return { subtree: { rootId: found.id, members, parentOf } };
}

/** The member a node's `ref` names: the id, or the problem at the node (decision 14). */
function memberOf(
  ctx: TreeContext,
  p: Project,
  subtree: Subtree,
  node: TreeNode,
  taken: Set<string>,
): { id: string | null } | { problem: TreeProblem } {
  const implicit = node.parent === null ? subtree.rootId : null;
  if (node.ref === undefined) {
    // A root with no `ref` is the `marking` itself: no other node may cite it.
    if (implicit !== null) taken.add(implicit);
    return { id: implicit };
  }
  const found = resolveRef(ctx, p, node.path, node.ref);
  if ('problem' in found) return found;
  if (node.parent === null && found.id !== subtree.rootId) {
    return {
      problem: problemAt(
        node.path,
        'invalid-arguments',
        'the `ref` of the root must be the `marking` of the operation (or left out)',
        { ref: node.ref },
      ),
    };
  }
  return outsideOrRepeated(subtree, node, found.id, taken);
}

function outsideOrRepeated(
  subtree: Subtree,
  node: TreeNode,
  id: string,
  taken: Set<string>,
): { id: string } | { problem: TreeProblem } {
  if (!subtree.parentOf.has(id)) {
    return {
      problem: problemAt(
        node.path,
        'invalid-arguments',
        `\`ref\` ${node.ref} is not a member of the subtree: only the instances that get_tree of the root puts in its tree can be updated`,
        { ref: node.ref },
      ),
    };
  }
  if (taken.has(id)) {
    return {
      problem: problemAt(
        node.path,
        'invalid-arguments',
        `\`ref\` ${node.ref} is already cited by another node`,
        { ref: node.ref },
      ),
    };
  }
  taken.add(id);
  return { id };
}

/** Decision 12: a matched instance keeps its type. */
function typeProblem(
  ctx: TreeContext,
  p: Project,
  node: TreeNode,
  id: string,
  resolved: Resolved | null,
): TreeProblem | null {
  const mc = markingComponent(p, ctx.catalog, id);
  if (resolved === null || mc === null) return null;
  const { typeRef } = resolved;
  if (typeRef.specId === mc.specId && typeRef.typeId === mc.typeId) return null;
  return problemAt(
    node.path,
    'invalid-arguments',
    `the node's type ${typeRef.specId}/${typeRef.typeId} differs from the instance's ${mc.specId}/${mc.typeId}: a matched instance keeps its type; drop \`ref\` to create a new instance (the old one is then removed)`,
    {
      type: `${typeRef.specId}/${typeRef.typeId}`,
      instance: `${mc.specId}/${mc.typeId}`,
    },
  );
}

interface NodeWalk {
  readonly seen: Set<string>;
  readonly taken: Set<string>;
  readonly rootTakesSlot: boolean;
  readonly resolved: (Resolved | null)[];
}

/** The problems of one node: `create_tree`'s, its match and, for a matched one, its type; and what it matched. */
function nodeCheck(
  ctx: TreeContext,
  p: Project,
  subtree: Subtree,
  node: TreeNode,
  walk: NodeWalk,
): { found: TreeProblem[]; matched: string | null } {
  const parent = node.parent === null ? null : (walk.resolved[node.parent] ?? null);
  const checked = nodeProblemsOf(ctx, p, walk.rootTakesSlot, node, parent, walk.seen);
  walk.resolved.push(checked.resolved);
  const found = [...checked.found];
  const member = memberOf(ctx, p, subtree, node, walk.taken);
  if ('problem' in member) {
    found.push(member.problem);
    return { found, matched: null };
  }
  const type =
    member.id === null ? null : typeProblem(ctx, p, node, member.id, checked.resolved);
  if (type !== null) found.push(type);
  return { found, matched: member.id };
}

/** The problems of the nodes: `create_tree`'s on every node, plus the match and the type of a matched one. */
function nodeChecks(
  ctx: TreeContext,
  p: Project,
  subtree: Subtree,
  nodes: readonly TreeNode[],
): { found: TreeProblem[]; matched: (string | null)[]; resolved: (Resolved | null)[] } {
  const rootParent = projectIndex(p).markings.get(subtree.rootId)?.parentId ?? null;
  const walk: NodeWalk = {
    seen: new Set(),
    taken: new Set(),
    rootTakesSlot: rootParent !== null && materializedIds(p).has(rootParent),
    resolved: [],
  };
  const found: TreeProblem[] = [];
  const matched: (string | null)[] = [];
  for (const node of nodes) {
    const checked = nodeCheck(ctx, p, subtree, node, walk);
    found.push(...checked.found);
    matched.push(checked.matched);
  }
  return { found, matched, resolved: walk.resolved };
}

/**
 * The first pass: every problem of the update at once, by node, and nothing changed. The shape problems come first,
 * then the ones that need the libraries and the subtree (the match, the type, `create_tree`'s own).
 */
export function checkBatchTreeUpdate(
  ctx: TreeContext,
  p: Project,
  args: UpdateTreeArgs,
): Checked {
  const scan = scanIntentTree(args.tree, ROOT_PATH, { allowRef: true });
  const read = readSubtree(ctx, p, args.marking);
  if ('problem' in read) return emptyPlan([read.problem, ...scan.problems], scan.nodes);
  const checks = nodeChecks(ctx, p, read.subtree, scan.nodes);
  const found = inNodeOrder([...scan.problems, ...checks.found]);
  return {
    nodes: scan.nodes,
    ...capProblems(found),
    matched: checks.matched,
    resolved: checks.resolved,
    subtree: read.subtree,
  };
}

// ---------------------------------------------------------------------------
// What a matched instance takes (decision 10)

/** Whether two values of a field are the same instance of it: tables compare by their cells, without `_id`. */
function sameField(field: SpecField, a: JsonValue | undefined, b: JsonValue | undefined) {
  if (isEmptyTreeField(field, a) && isEmptyTreeField(field, b)) return true;
  return stableJson(rowCellsOf(a ?? null)) === stableJson(rowCellsOf(b ?? null));
}

/** A table's rows with the `_id` of the stored row at the same index, at every level (the new rows get none). */
function rowsWithIds(
  columns: readonly SpecColumn[],
  want: JsonValue,
  stored: JsonValue | undefined,
): JsonValue {
  if (!Array.isArray(want)) return want;
  const old = Array.isArray(stored) ? stored : [];
  return want.map((row, index) => {
    if (!isRecord(row)) return row;
    const before = old[index];
    const was = isRecord(before) ? before : undefined;
    const cells = Object.fromEntries(
      Object.entries(row).map(([key, cell]) => {
        const column = columns.find((c) => c.key === key);
        return [key, column === undefined ? cell : withIds(column, cell, was?.[key])];
      }),
    );
    const id = was?._id;
    return typeof id === 'string' && cells._id === undefined
      ? { ...cells, _id: id }
      : cells;
  });
}

/** An object's cells with the row ids of the tables inside it. */
function objectWithIds(
  fields: readonly SpecColumn[],
  want: JsonValue,
  stored: JsonValue | undefined,
): JsonValue {
  if (!isRecord(want)) return want;
  const was = isRecord(stored) ? stored : undefined;
  return Object.fromEntries(
    Object.entries(want).map(([key, cell]) => {
      const field = fields.find((f) => f.key === key);
      return [key, field === undefined ? cell : withIds(field, cell, was?.[key])];
    }),
  );
}

function withIds(spec: SpecColumn, want: JsonValue, stored: JsonValue | undefined) {
  if (spec.type === 'table') return rowsWithIds(spec.columns, want, stored);
  if (spec.type === 'object') return objectWithIds(spec.fields, want, stored);
  return want;
}

/**
 * The fields a node writes on its instance: the ones whose value (the node's, or the one a creation gives when the
 * node leaves it out) is not the resolved one already. A table keeps the `_id` of the row at the same index.
 */
function valuesToWrite(
  ctx: TreeContext,
  p: Project,
  marking: Marking,
  mc: MarkingComponent,
  node: TreeNode,
): Values {
  const born =
    bornValues(p, ctx.catalog, mc.specId, mc.typeId, marking.containerId) ?? {};
  const resolved = resolvedPlain(p, mc.annotation, mc.type);
  const stored = mc.annotation.values ?? {};
  const out: Values = {};
  for (const field of mc.type.fields) {
    const given = node.values !== undefined && Object.hasOwn(node.values, field.key);
    const want = (given ? node.values?.[field.key] : born[field.key]) ?? null;
    if (sameField(field, want, resolved[field.key])) continue;
    out[field.key] = withIds(field, want, stored[field.key]);
  }
  return out;
}

/** The stored value of a field of the annotation, as text that tells two values apart (row ids included). */
function storedText(p: Project, annotationId: string, key: string): string {
  const annotation = projectIndex(p).annotations.get(annotationId);
  return stableJson(annotation?.values?.[key] ?? null);
}

/** Writes the fields one by one through the caller's hook and keeps the ones that changed what is stored. */
function writeValues(
  ctx: TreeContext,
  p: Project,
  annotationId: string,
  values: Values,
): { project: Project; changed: string[] } {
  let project = p;
  const changed: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    const next = ctx.annotate.setValues(project, annotationId, { [key]: value });
    if (storedText(next, annotationId, key) === storedText(project, annotationId, key)) {
      continue;
    }
    project = next;
    changed.push(`values.${key}`);
  }
  return { project, changed };
}

// ---------------------------------------------------------------------------
// Slots

/** The slot a node takes in a parent with several: its own, or the one a creation picks given the counts. */
function slotOfNode(
  p: Project,
  node: TreeNode,
  parent: Resolved,
  child: Resolved,
  counts: Map<string, number>,
): string | undefined {
  if (node.slot !== undefined) return node.slot;
  const placement = typeSlots(
    p,
    parent.typeRef.specId,
    parent.typeRef.typeId,
    parent.component.component,
  );
  const chosen = slotForPlacement(placement, { typeId: child.typeRef.typeId, counts });
  return chosen.ok ? chosen.id : undefined;
}

/**
 * The slot each node asks for: its own, or the one a creation would pick (the first slot of the parent that takes
 * its type and has room, counting the siblings before it, the asked slots too), only where the parent has several.
 */
function planSlots(
  p: Project,
  nodes: readonly TreeNode[],
  resolved: readonly (Resolved | null)[],
): (string | undefined)[] {
  const slots = nodes.map((node) => node.slot);
  const counts = new Map<number, Map<string, number>>();
  nodes.forEach((node, index) => {
    const parent = node.parent === null ? null : resolved[node.parent];
    const child = resolved[index];
    if (node.parent === null || parent == null || child == null) return;
    const several =
      typeSlots(
        p,
        parent.typeRef.specId,
        parent.typeRef.typeId,
        parent.component.component,
      ).length > 1;
    if (!several) return;
    const own = counts.get(node.parent) ?? new Map<string, number>();
    counts.set(node.parent, own);
    const slot = slotOfNode(p, node, parent, child, own);
    slots[index] = slot;
    if (slot !== undefined) own.set(slot, (own.get(slot) ?? 0) + 1);
  });
  return slots;
}

/** The slot a marking is in: the stored one, or the one its geometry gives in a parent with several. */
function currentSlot(ctx: TreeContext, p: Project, marking: Marking): string | undefined {
  if (marking.slot !== undefined || marking.parentId === null) return marking.slot;
  return slotAssignment(p, ctx.catalog, ctx.measurer, marking.parentId).get(marking.id);
}

// ---------------------------------------------------------------------------
// The second pass

/** An `UpdatedTreeNode` while the update runs: `position` is added once the order is final. */
interface MutableUpdated extends UpdatedTreeNode {
  readonly changed: string[];
}

interface State {
  project: Project;
  readonly nodes: readonly TreeNode[];
  readonly matched: readonly (string | null)[];
  readonly slots: readonly (string | undefined)[];
  /** The marking of each node once placed: the matched member, or the one created. */
  readonly ids: (string | null)[];
  readonly created: Map<number, CreatedTreeNode>;
  readonly updated: Map<number, MutableUpdated>;
  /** The indexes of each node's children, in order. */
  readonly kids: readonly (readonly number[])[];
  readonly problems: TreeProblem[];
  readonly defined: string[];
}

/** The `update_marking` arguments that put a matched node where it belongs, or `null` when it is there. */
function placeArgs(
  ctx: TreeContext,
  st: State,
  index: number,
  marking: Marking,
): { parent: string; slot?: string } | null {
  const node = st.nodes[index]!;
  const slot = st.slots[index];
  const parentId =
    node.parent === null ? marking.parentId : (st.ids[node.parent] ?? null);
  if (parentId === null) return null;
  const sameParent = marking.parentId === parentId;
  if (
    sameParent &&
    (slot === undefined || currentSlot(ctx, st.project, marking) === slot)
  ) {
    return null;
  }
  return { parent: parentId, ...(slot === undefined ? {} : { slot }) };
}

/** What `update_marking` changed on a marking, in the words of the report. */
function structureChanges(before: Marking, after: Marking): string[] {
  const changed: string[] = [];
  if (before.parentId !== after.parentId) changed.push('parent');
  if (before.slot !== after.slot) changed.push('slot');
  return changed;
}

/** The own layout keys a node cites that differ from the marking's (an uncited key stays; `update_marking` clears one). */
function ownLayoutArgs(node: TreeNode, marking: Marking): UpdateMarkingArgs | null {
  const args: Record<string, unknown> = {};
  for (const key of ['align', 'justify', 'weight', 'weightFill', 'span'] as const) {
    if (node[key] !== undefined && node[key] !== marking[key]) args[key] = node[key];
  }
  return Object.keys(args).length === 0 ? null : (args as UpdateMarkingArgs);
}

/** The name and the place of a matched instance, through `update_marking`; returns what changed. */
function updateStructure(
  ctx: TreeContext,
  st: State,
  index: number,
  id: string,
): { project: Project; changed: string[] } {
  const node = st.nodes[index]!;
  let project = st.project;
  const changed: string[] = [];
  const before = projectIndex(project).markings.get(id)!;
  if (before.name !== (node.name ?? null)) {
    project = updateBatchMarking(ctx, project, id, { name: node.name ?? null }).project;
    changed.push('name');
  }
  const layout = ownLayoutArgs(node, before);
  if (layout !== null) {
    project = updateBatchMarking(ctx, project, id, layout).project;
    changed.push('own layout');
  }
  const place = placeArgs(ctx, { ...st, project }, index, before);
  if (place !== null) {
    project = updateBatchMarking(ctx, project, id, place).project;
    changed.push(...structureChanges(before, projectIndex(project).markings.get(id)!));
  }
  return { project, changed };
}

/** A matched node: its instance takes the node's values, name, parent and slot. */
function updateMember(ctx: TreeContext, st: State, index: number, id: string): void {
  const node = st.nodes[index]!;
  const marking = projectIndex(st.project).markings.get(id)!;
  const mc = markingComponent(st.project, ctx.catalog, id)!;
  const written = writeValues(
    ctx,
    st.project,
    mc.annotation.id,
    valuesToWrite(ctx, st.project, marking, mc, node),
  );
  const structure = updateStructure(ctx, { ...st, project: written.project }, index, id);
  st.project = structure.project;
  st.ids[index] = id;
  defineAliases(ctx, node, id, mc.annotation.id, st.defined);
  st.updated.set(index, {
    node: node.path,
    markingId: id,
    annotationId: mc.annotation.id,
    changed: [...written.changed, ...structure.changed],
  });
}

/** A node without `ref`: a new instance inside its parent node's marking, as `create_tree` creates it. */
function createMember(ctx: TreeContext, st: State, index: number): void {
  const node = st.nodes[index]!;
  const parentId = st.ids[node.parent!];
  if (parentId === null || parentId === undefined) return;
  const slot = st.slots[index];
  const made = createBatchMarking(ctx, st.project, {
    inside: parentId,
    ...(slot === undefined ? {} : { slot }),
    ...(node.name === undefined ? {} : { name: node.name }),
    annotation: {
      type: node.type ?? '',
      ...(node.values === undefined ? {} : { values: node.values }),
    },
  });
  st.project = made.project;
  ctx.created?.(made.markingId);
  defineAliases(ctx, node, made.markingId, made.annotationId, st.defined);
  st.ids[index] = made.markingId;
  st.created.set(index, createdTreeNode(node, made));
}

/** One node of the walk; a refusal of the model is a problem of the node. */
function applyNode(ctx: TreeContext, st: State, index: number): void {
  const member = st.matched[index] ?? null;
  const node = st.nodes[index]!;
  try {
    if (member === null) createMember(ctx, st, index);
    else updateMember(ctx, st, index, member);
  } catch (error) {
    st.problems.push(problemOf(ctx, node.path, error));
  }
}

// ---------------------------------------------------------------------------
// Order and removals

/** The indexes of the children of each node, in order (one pass). */
function childIndexes(nodes: readonly TreeNode[]): number[][] {
  const kids: number[][] = nodes.map(() => []);
  nodes.forEach((node, index) => {
    if (node.parent !== null) kids[node.parent]!.push(index);
  });
  return kids;
}

/** The ids of a node's children that were placed, in the order of the node. */
function childIds(st: State, parentIndex: number): string[] {
  return st.kids[parentIndex]!.flatMap((index) =>
    st.ids[index] == null ? [] : [st.ids[index]!],
  );
}

/** The siblings of a parent's tree children in the project, with the tree's own in the order of the tree. */
function reordered(p: Project, parentId: string, wanted: readonly string[]) {
  const first = projectIndex(p).markings.get(wanted[0]!);
  const group = (projectIndex(p).children.get(parentId) ?? [])
    .filter((m) => m.containerId === first?.containerId)
    .map((m) => m.id);
  const own = new Set(wanted);
  let next = 0;
  const target = group.map((id) => (own.has(id) ? wanted[next++]! : id));
  return { group, target };
}

/** The tree children of one parent put in the order of the node, as many `reorderMarking` calls as it takes. */
function reorderChildren(
  p: Project,
  parentId: string,
  wanted: readonly string[],
): Project {
  if (wanted.length < 2) return p;
  const { group, target } = reordered(p, parentId, wanted);
  let project = p;
  for (let index = 0; index < target.length; index++) {
    if (group[index] === target[index]) continue;
    const from = group.indexOf(target[index]!);
    group.splice(from, 1);
    group.splice(index, 0, target[index]!);
    project = reorderMarking(project, target[index]!, index);
  }
  return project;
}

function reorderAll(st: State): void {
  st.nodes.forEach((_node, index) => {
    const id = st.ids[index];
    if (id == null) return;
    st.project = reorderChildren(st.project, id, childIds(st, index));
  });
}

/** What goes with a removed member: everything below it, except the branches a node cites (they move out). */
function branchSize(
  p: Project,
  members: ReadonlySet<string>,
  cited: ReadonlySet<string>,
  id: string,
): { descendants: number; omitted: number } {
  const { children } = projectIndex(p);
  let descendants = 0;
  let omitted = 0;
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    for (const kid of children.get(queue[i]!) ?? []) {
      if (cited.has(kid.id)) continue;
      descendants++;
      if (!members.has(kid.id)) omitted++;
      queue.push(kid.id);
    }
  }
  return { descendants, omitted };
}

/** What no node cites, as the topmost members of each removed branch (the original project's structure). */
function removalPlan(
  p: Project,
  subtree: Subtree,
  cited: ReadonlySet<string>,
): { plan: RemovedTreeMember[]; nodeOf: Map<string, string | null> } {
  const { markings } = projectIndex(p);
  const members = new Set(subtree.members);
  const plan: RemovedTreeMember[] = [];
  const nodeOf = new Map<string, string | null>();
  for (const id of subtree.members) {
    const parent = subtree.parentOf.get(id) ?? null;
    if (cited.has(id) || parent === null || !cited.has(parent)) continue;
    plan.push({
      markingId: id,
      name: markings.get(id)!.name,
      typeRef: markingComponentRef(p, id),
      ...branchSize(p, members, cited, id),
    });
    nodeOf.set(id, parent);
  }
  return { plan, nodeOf };
}

function markingComponentRef(p: Project, id: string): AnnotationTypeRef | null {
  const annotations = projectIndex(p).annotationsByMarking.get(id) ?? [];
  return annotations.find((a) => a.type !== null)?.type ?? null;
}

/** Removes the members nobody cites; a refusal (a locked one) is a problem of the node that cites its parent. */
function removeUncited(
  ctx: TreeContext,
  st: State,
  plan: readonly RemovedTreeMember[],
  parents: ReadonlyMap<string, string | null>,
): void {
  for (const removed of plan) {
    try {
      st.project = removeMarking(st.project, removed.markingId);
    } catch (error) {
      const parent = parents.get(removed.markingId) ?? null;
      const index = st.ids.findIndex((id) => id === parent);
      st.problems.push(problemOf(ctx, st.nodes[index]?.path, error));
    }
  }
}

/** Which matched members changed their place among the siblings that kept their parent (`position`). */
function markPositions(st: State, subtree: Subtree): void {
  const oldKids = new Map<string, string[]>();
  for (const id of subtree.members) {
    const parent = subtree.parentOf.get(id) ?? null;
    if (parent !== null) oldKids.set(parent, [...(oldKids.get(parent) ?? []), id]);
  }
  const byMarking = new Map([...st.updated.values()].map((u) => [u.markingId, u]));
  st.nodes.forEach((_node, parentIndex) => {
    const parentId = st.ids[parentIndex];
    if (parentId == null) return;
    const before = oldKids.get(parentId) ?? [];
    const now = childIds(st, parentIndex).filter((id) => before.includes(id));
    const old = before.filter((id) => now.includes(id));
    now.forEach((id, rank) => {
      if (old[rank] === id) return;
      const entry = byMarking.get(id);
      if (entry !== undefined && !entry.changed.includes('position')) {
        entry.changed.push('position');
      }
    });
  });
}

// ---------------------------------------------------------------------------
// The generator

/** The created nodes with the marking as the final project stores it (a later move can settle an earlier one). */
function storedCreated(st: State): CreatedTreeNode[] {
  const { markings } = projectIndex(st.project);
  return [...st.created.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, made]) => ({
      ...made,
      marking: markings.get(made.markingId) ?? made.marking,
    }));
}

function succeeded(st: State, removed: readonly RemovedTreeMember[]): TreeUpdateOutcome {
  const updated = [...st.updated.entries()].sort(([a], [b]) => a - b).map(([, u]) => u);
  const changed = updated.filter((u) => u.changed.length > 0);
  return {
    ok: true,
    project: st.project,
    created: storedCreated(st),
    updated: changed,
    removed,
    unchanged: updated.length - changed.length,
  };
}

/**
 * The tree update, one node at a time: the generator yields after each node (the caller reports the progress) and
 * returns the outcome. The first pass runs before anything changes. A node the model refuses is a problem of its
 * own and its siblings still go on, so one run lists them all; the project returned then is the one given. Order of
 * the steps: the nodes in pre-order (each parent is placed before its children, so a move never goes under what it
 * holds), then the order among siblings, then the removal of the members nobody cites (a member a node moved out
 * of one is no longer under it).
 */
export function* updateBatchTreeSteps(
  ctx: TreeContext,
  p: Project,
  args: UpdateTreeArgs,
): Generator<TreeStep, TreeUpdateOutcome, undefined> {
  const checked = checkBatchTreeUpdate(ctx, p, args);
  if (checked.problems.length > 0 || checked.subtree === null) {
    return {
      ok: false,
      project: p,
      problems: checked.problems,
      omitted: checked.omitted,
    };
  }
  const { nodes, subtree } = checked;
  const cited = new Set(checked.matched.filter((id): id is string => id !== null));
  const { plan, nodeOf } = removalPlan(p, subtree, cited);
  const st: State = {
    project: p,
    nodes,
    matched: checked.matched,
    slots: planSlots(p, nodes, checked.resolved),
    ids: nodes.map(() => null),
    kids: childIndexes(nodes),
    created: new Map(),
    updated: new Map(),
    problems: [],
    defined: [],
  };
  let kept = false;
  try {
    for (let index = 0; index < nodes.length; index++) {
      applyNode(ctx, st, index);
      yield { node: nodes[index]!.path, done: index + 1, total: nodes.length };
    }
    if (st.problems.length === 0) {
      reorderAll(st);
      removeUncited(ctx, st, plan, nodeOf);
      markPositions(st, subtree);
    }
    if (st.problems.length > 0) {
      return { ok: false, project: p, ...capProblems(st.problems) };
    }
    kept = true;
    return succeeded(st, plan);
  } finally {
    if (!kept) for (const alias of st.defined) ctx.aliases.forget(alias);
  }
}

/** `updateBatchTreeSteps` run to its end. */
export function updateBatchTree(
  ctx: TreeContext,
  p: Project,
  args: UpdateTreeArgs,
): TreeUpdateOutcome {
  const steps = updateBatchTreeSteps(ctx, p, args);
  for (let next = steps.next(); ; next = steps.next()) {
    if (next.done === true) return next.value;
  }
}
