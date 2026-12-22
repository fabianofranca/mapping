import { markingComponent, type MarkingComponent } from './componentCatalog';
import type { ComponentCatalog } from './componentCatalog';
import { bornValues, slotAssignment } from './componentMarkings';
import type { TextMeasurer } from './components/instantiate';
import type { IntentNode } from './intentTree';
import { nodePath, ROOT_PATH } from './intentTree';
import type { PeopleLookup } from './mentions';
import { materializedIds } from './nature';
import { projectIndex } from './projectIndex';
import { resolvedPlain } from './styleResolve';
import { slotFlows, type SlotFlow } from './slotFlow';
import { treeMembers, treeRoots } from './materializedTrees';
import { slotForPlacement, type PlacementSlot } from './components/slots';
import { typeSlots } from './specSlots';
import { isEmptyValue } from './typed';
import type { SpecField } from './spec';
import type { JsonValue, Marking, Project, RefValue } from './types';

// The way back of the intent tree (`docs/TREE-FORMAT.md`, "Reading a tree"): a materialized tree of the project
// written as the `create_tree` entry that creates it again in the same place (decision 15), what that tree does
// not carry (decision 16) and its values in the smallest form that creates the same instance (decision 17).
// Pure: no browser API, lookups through `projectIndex`, `treeRoots` and `treeMembers`.

/** The most omissions an entry lists; the rest is counted in `omittedMore`. */
export const MAX_OMISSIONS = 50;

/** Why a part of the screen is not in the tree (the `reason` of decision 16's table). */
export type OmissionReason =
  | 'observation'
  | 'outside-slot'
  | 'position'
  | 'annotations'
  | 'properties'
  | 'reference';

/** A part of the screen the tree does not carry. `node` is the tree node it is attached to, when there is one. */
export interface Omission {
  readonly reason: OmissionReason;
  readonly markingId: string;
  readonly node?: string;
  /** `properties`: which (`source`, `anchor`, `locked`, `needsReview`, `decorative`, `annotationName`); `reference`: the field. */
  readonly keys?: readonly string[];
}

/** What the reader needs from its caller. */
export interface TreeReadContext {
  readonly catalog: ComponentCatalog;
  readonly measurer: TextMeasurer;
  /** The `mapping://` reference of an annotation, for a reference value. */
  readonly annotationRef: (annotationId: string) => string;
  /** The names the drawing reads (`drawingValues`): the slot a child is in is read with the widths they give. */
  readonly people?: PeopleLookup | undefined;
}

/** What to read: every tree in a container, or the trees at a marking (see `readTrees`). */
export type TreeTarget =
  | { readonly kind: 'container'; readonly id: string }
  | { readonly kind: 'marking'; readonly id: string };

/** The `create_tree` that creates one tree again in the same place, with what it does not carry. */
export interface TreeEntry {
  /** The marking of the root node. */
  readonly rootId: string;
  readonly containerId: string;
  /** The root's top-left corner in container pixels: a root with no materialized parent. */
  readonly at?: { readonly x: number; readonly y: number };
  /** The marking that receives the root: its stored parent (absent on a root with no parent). */
  readonly inside?: string;
  readonly tree: IntentNode;
  readonly nodes: number;
  /** How many levels the tree has (the root is the first). */
  readonly levels: number;
  /** Each node path's marking, in pre-order. */
  readonly paths: Readonly<Record<string, string>>;
  /** At most `MAX_OMISSIONS`, in the order of the nodes. */
  readonly omitted: readonly Omission[];
  /** How many more omissions the cap left out. */
  readonly omittedMore: number;
}

type MutableNode = { -readonly [K in keyof IntentNode]: IntentNode[K] };
type Values = Record<string, JsonValue>;

/** A parent's slots: the keys the drawing has, how each lays its children out and what a placement reads. */
interface SlotInfo {
  readonly flows: ReadonlyMap<string, SlotFlow>;
  readonly assigned: ReadonlyMap<string, string>;
  readonly placement: readonly PlacementSlot[];
}

interface Walk {
  readonly p: Project;
  readonly ctx: TreeReadContext;
  /** The markings of the tree: a reference to one of their annotations points inside it. */
  readonly members: ReadonlySet<string>;
  readonly omitted: Omission[];
  readonly paths: Record<string, string>;
  readonly born: Map<string, Values | undefined>;
  nodes: number;
}

// ---------------------------------------------------------------------------------------------------------------
// values

/** The stored form of a table without its row ids, so two tables compare by their cells. */
export function rowCellsOf(rows: JsonValue): JsonValue {
  if (!Array.isArray(rows)) return rows;
  return rows.map((row) => {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) return row;
    const { _id, ...cells } = row as Record<string, JsonValue>;
    void _id;
    return cells;
  });
}

/** A JSON text that does not depend on the order of an object's keys. */
export function stableJson(value: JsonValue | undefined): string {
  if (value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, JsonValue>;
    const entries = Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

export function isEmptyTreeField(
  field: SpecField,
  value: JsonValue | undefined,
): boolean {
  if (field.type === 'table') {
    return (
      value === undefined ||
      value === null ||
      (Array.isArray(value) && value.length === 0)
    );
  }
  return isEmptyValue(value);
}

/** The values an instance of the type is born with, once per type of the walk. */
function bornOf(walk: Walk, mc: MarkingComponent, containerId: string | null): Values {
  const key = `${mc.specId}/${mc.typeId}`;
  if (!walk.born.has(key)) {
    walk.born.set(
      key,
      bornValues(walk.p, walk.ctx.catalog, mc.specId, mc.typeId, containerId),
    );
  }
  return walk.born.get(key) ?? {};
}

/** A stored reference as the creation takes it: `{ annotation, key?, row?, entry? }` with a `mapping://` target. */
function refForm(walk: Walk, ref: RefValue): { form: Values; internal: boolean } {
  const target = projectIndex(walk.p).annotations.get(ref.annotationId);
  const form: Values = { annotation: walk.ctx.annotationRef(ref.annotationId) };
  if ('key' in ref) form.key = ref.key;
  if ('rowId' in ref) form.row = ref.rowId;
  if ('entryId' in ref) form.entry = ref.entryId;
  return { form, internal: target !== undefined && walk.members.has(target.markingId) };
}

function isRefValue(value: JsonValue): value is Record<string, JsonValue> & RefValue {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof (value as Record<string, JsonValue>).annotationId === 'string'
  );
}

/** One value as `create_tree` takes it: references with a `mapping://` target, tables without `_id`. */
function outValue(
  walk: Walk,
  field: SpecField,
  value: JsonValue,
  internal: string[],
): JsonValue {
  const convert = (cell: JsonValue): JsonValue => {
    if (!isRefValue(cell)) return cell;
    const made = refForm(walk, cell);
    if (made.internal) internal.push(field.key);
    return made.form;
  };
  if (field.type === 'ref') return convert(value);
  if (field.type !== 'table' || !Array.isArray(value)) return value;
  const refColumns = new Set(
    field.columns.filter((c) => c.type === 'ref').map((c) => c.key),
  );
  return value.map((row) => {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) return row;
    const cells: Values = {};
    for (const [column, cell] of Object.entries(row as Record<string, JsonValue>)) {
      if (column === '_id') continue;
      cells[column] = refColumns.has(column) ? convert(cell) : cell;
    }
    return cells;
  });
}

/** The node's `values` (decision 17) and the fields whose reference points inside the tree. */
function valuesOf(
  walk: Walk,
  marking: Marking,
  mc: MarkingComponent,
): { values: Values | undefined; internal: string[] } {
  const born = bornOf(walk, mc, marking.containerId);
  const stored = resolvedPlain(walk.p, mc.annotation, mc.type);
  const values: Values = {};
  const internal: string[] = [];
  for (const field of mc.type.fields) {
    const have = stored[field.key];
    const empty = isEmptyTreeField(field, have);
    if (empty && isEmptyTreeField(field, born[field.key])) continue;
    if (empty) {
      values[field.key] = null;
      continue;
    }
    const same =
      stableJson(rowCellsOf(have as JsonValue)) ===
      stableJson(rowCellsOf(born[field.key] ?? null));
    // Converted either way: a reference that points inside the tree is noted even when it is the born one.
    const shown = outValue(walk, field, have as JsonValue, internal);
    if (!same) values[field.key] = shown;
  }
  return { values: Object.keys(values).length === 0 ? undefined : values, internal };
}

// ---------------------------------------------------------------------------------------------------------------
// slots and omissions

function slotInfoOf(walk: Walk, parentId: string): SlotInfo {
  const flows = slotFlows(walk.p, walk.ctx.catalog, parentId, walk.ctx.people);
  if (flows.size <= 1) return { flows, assigned: new Map(), placement: [] };
  const mc = markingComponent(walk.p, walk.ctx.catalog, parentId);
  return {
    flows,
    assigned: slotAssignment(
      walk.p,
      walk.ctx.catalog,
      walk.ctx.measurer,
      parentId,
      walk.ctx.people,
    ),
    placement: mc === null ? [] : typeSlots(walk.p, mc.specId, mc.typeId, mc.component),
  };
}

/** The properties of a marking that a tree does not carry (`keys` of the `properties` omission). */
function propertyKeys(marking: Marking, mc: MarkingComponent): string[] {
  const keys: string[] = [];
  if (marking.source !== null) keys.push('source');
  if (marking.anchor !== undefined && marking.anchor !== null) keys.push('anchor');
  if (marking.locked) keys.push('locked');
  if (marking.needsReview) keys.push('needsReview');
  if (marking.decorative !== (mc.type.decorative === true)) keys.push('decorative');
  if (mc.annotation.name !== null) keys.push('annotationName');
  return keys;
}

function note(walk: Walk, omission: Omission): void {
  walk.omitted.push(omission);
}

/** The omissions that come from the marking itself (decision 16: annotations, properties, reference). */
function noteOwn(
  walk: Walk,
  marking: Marking,
  mc: MarkingComponent,
  path: string,
  internal: readonly string[],
): void {
  const base = { markingId: marking.id, node: path };
  const others = (projectIndex(walk.p).annotationsByMarking.get(marking.id) ?? []).some(
    (a) => a.id !== mc.annotation.id,
  );
  if (others) note(walk, { reason: 'annotations', ...base });
  const keys = propertyKeys(marking, mc);
  if (keys.length > 0) note(walk, { reason: 'properties', ...base, keys });
  if (internal.length > 0) {
    note(walk, { reason: 'reference', ...base, keys: [...new Set(internal)] });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// the walk

interface Frame {
  readonly marking: Marking;
  readonly node: MutableNode;
  readonly path: string;
  readonly slots: SlotInfo | null;
}

function nodeOf(
  walk: Walk,
  marking: Marking,
  mc: MarkingComponent,
  path: string,
  slot: string | undefined,
): MutableNode {
  const { values, internal } = valuesOf(walk, marking, mc);
  noteOwn(walk, marking, mc, path, internal);
  walk.paths[path] = marking.id;
  walk.nodes++;
  return {
    type: `${mc.specId}/${mc.typeId}`,
    ...(values === undefined ? {} : { values }),
    ...(marking.name === null ? {} : { name: marking.name }),
    ...(slot === undefined ? {} : { slot }),
    ...(marking.align === undefined ? {} : { align: marking.align }),
    ...(marking.justify === undefined ? {} : { justify: marking.justify }),
    ...(marking.weight === undefined ? {} : { weight: marking.weight }),
    ...(marking.weightFill === undefined ? {} : { weightFill: marking.weightFill }),
    ...(marking.span === undefined ? {} : { span: marking.span }),
  };
}

/** The slot a child sits in and whether it is in one: `outside` when the parent has no such slot. */
function slotOfChild(
  slots: SlotInfo,
  child: Marking,
): { slot: string | undefined; outside: boolean } {
  if (slots.flows.size === 0) return { slot: undefined, outside: true };
  if (slots.flows.size === 1) return { slot: undefined, outside: false };
  const slot = child.slot ?? slots.assigned.get(child.id);
  if (slot === undefined || !slots.flows.has(slot))
    return { slot: undefined, outside: true };
  return { slot, outside: false };
}

/** The slot of the root of a subtree read from inside a materialized parent (decision 15). */
function rootSlot(walk: Walk, root: Marking): string | undefined {
  if (root.parentId === null || !materializedIds(walk.p).has(root.parentId))
    return undefined;
  const slots = slotInfoOf(walk, root.parentId);
  return slotOfChild(slots, root).slot;
}

/** A child of the tree: its marking, what draws it and the `slot` the node carries (absent when placement gives it). */
interface Kid {
  readonly marking: Marking;
  readonly mc: MarkingComponent;
  readonly slot: string | undefined;
  /** The slot the child is in, whether or not the node carries it. */
  readonly actual: string | undefined;
}

/** The `slot` a node carries: none when the placement the creation uses would pick the child's own slot. */
function carriedSlot(
  slots: SlotInfo,
  counts: Map<string, number>,
  mc: MarkingComponent,
  actual: string | undefined,
): string | undefined {
  if (actual === undefined) return undefined;
  const chosen = slotForPlacement(slots.placement, { typeId: mc.typeId, counts });
  counts.set(actual, (counts.get(actual) ?? 0) + 1);
  return chosen.ok && chosen.id === actual ? undefined : actual;
}

/** The children of a frame that are in the tree; the ones it leaves out go to `omitted`. */
function childrenOf(walk: Walk, frame: Frame): Kid[] {
  const materialized = materializedIds(walk.p);
  const kids = projectIndex(walk.p).children.get(frame.marking.id) ?? [];
  const counts = new Map<string, number>();
  const found: Kid[] = [];
  for (const marking of kids) {
    if (!materialized.has(marking.id)) {
      note(walk, { reason: 'observation', markingId: marking.id, node: frame.path });
      continue;
    }
    const mc = markingComponent(walk.p, walk.ctx.catalog, marking.id);
    const where =
      frame.slots === null
        ? { slot: undefined, outside: true }
        : slotOfChild(frame.slots, marking);
    if (mc === null || where.outside || frame.slots === null) {
      note(walk, { reason: 'outside-slot', markingId: marking.id, node: frame.path });
      continue;
    }
    const slot = carriedSlot(frame.slots, counts, mc, where.slot);
    found.push({ marking, mc, slot, actual: where.slot });
  }
  return found;
}

/** Whether the child is in a slot that keeps a position of its own (a plain `none` slot). */
function keepsPosition(frame: Frame, slot: string | undefined): boolean {
  const flows = frame.slots?.flows;
  if (flows === undefined || flows.size === 0) return false;
  const key = slot ?? [...flows.keys()][0]!;
  return flows.get(key)?.type === 'none';
}

function readFrom(walk: Walk, root: Marking): { tree: IntentNode } | null {
  const mc = markingComponent(walk.p, walk.ctx.catalog, root.id);
  if (mc === null) return null;
  const top = nodeOf(walk, root, mc, ROOT_PATH, rootSlot(walk, root));
  const stack: Frame[] = [
    { marking: root, node: top, path: ROOT_PATH, slots: slotInfoOf(walk, root.id) },
  ];
  for (let frame = stack.pop(); frame !== undefined; frame = stack.pop()) {
    const added: Frame[] = [];
    const kids = childrenOf(walk, frame);
    const list: IntentNode[] = [];
    if (kids.length > 0) frame.node.children = list;
    for (const { marking, mc: kidMc, slot, actual } of kids) {
      const path = nodePath(frame.path, list.length);
      const node = nodeOf(walk, marking, kidMc, path, slot);
      if (keepsPosition(frame, actual)) {
        note(walk, { reason: 'position', markingId: marking.id, node: path });
      }
      list.push(node);
      added.push({ marking, node, path, slots: slotInfoOf(walk, marking.id) });
    }
    // Reversed, so the pre-order of the paths follows the order of the children.
    for (let i = added.length - 1; i >= 0; i--) stack.push(added[i]!);
  }
  return { tree: top };
}

// ---------------------------------------------------------------------------------------------------------------
// entries

function placeOf(p: Project, root: Marking): Pick<TreeEntry, 'at' | 'inside'> {
  const parent = root.parentId;
  const at = { x: root.rect.x, y: root.rect.y };
  if (parent === null) return { at };
  return materializedIds(p).has(parent) ? { inside: parent } : { inside: parent, at };
}

/** The child indexes of a node path (`tree.children[2].children[0]` → 2, 0): the root has none. */
function pathIndexes(path: string | undefined): number[] {
  return [...(path ?? '').matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
}

/**
 * The items in the order of their node paths, a node before its children and the children in order (the walk notes a
 * node's own omissions and path before it descends into its earlier siblings). The sort is stable: what one node
 * noted keeps its order; an item with no node comes first.
 */
function inPreOrder<T>(
  items: readonly T[],
  pathOf: (item: T) => string | undefined,
): T[] {
  const keyed = items.map((item) => ({ item, key: pathIndexes(pathOf(item)) }));
  const compare = (a: number[], b: number[]): number => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) return a[i]! - b[i]!;
    }
    return a.length - b.length;
  };
  return keyed.sort((x, y) => compare(x.key, y.key)).map((k) => k.item);
}

/** The tree rooted at one materialized marking, as the `create_tree` entry that creates it again. */
function entryOf(p: Project, ctx: TreeReadContext, root: Marking): TreeEntry | null {
  if (root.containerId === null) return null;
  const members = new Set(treeMembers(p, root.id));
  const walk: Walk = {
    p,
    ctx,
    members,
    omitted: [],
    paths: {},
    born: new Map(),
    nodes: 0,
  };
  const read = readFrom(walk, root);
  if (read === null) return null;
  const omitted = inPreOrder(walk.omitted, (o) => o.node);
  return {
    rootId: root.id,
    containerId: root.containerId,
    ...placeOf(p, root),
    tree: read.tree,
    nodes: walk.nodes,
    levels:
      Math.max(...Object.keys(walk.paths).map((path) => pathIndexes(path).length)) + 1,
    paths: Object.fromEntries(inPreOrder(Object.entries(walk.paths), ([path]) => path)),
    omitted: omitted.slice(0, MAX_OMISSIONS),
    omittedMore: Math.max(0, omitted.length - MAX_OMISSIONS),
  };
}

/** The roots under an observation marking: the materialized markings it holds, through observation ones. */
function rootsUnder(p: Project, markingId: string): Marking[] {
  const materialized = materializedIds(p);
  const { children } = projectIndex(p);
  const found: Marking[] = [];
  const queue = [markingId];
  for (let i = 0; i < queue.length; i++) {
    for (const kid of children.get(queue[i]!) ?? []) {
      if (materialized.has(kid.id)) found.push(kid);
      else queue.push(kid.id);
    }
  }
  return found;
}

/** The root markings a target reads, in the order of the markings. */
function rootsOf(p: Project, target: TreeTarget): Marking[] {
  const { markings } = projectIndex(p);
  if (target.kind === 'container') {
    return treeRoots(p)
      .map((id) => markings.get(id))
      .filter((m): m is Marking => m !== undefined && m.containerId === target.id);
  }
  const marking = markings.get(target.id);
  if (marking === undefined) return [];
  return materializedIds(p).has(marking.id) ? [marking] : rootsUnder(p, marking.id);
}

/**
 * The trees a target holds, each as the `create_tree` entry that creates it again in the same place:
 * a container reads every tree in it (in the order of the markings), a materialized marking the subtree rooted at
 * it (a root of its tree or not) and an observation marking the trees whose root is inside it.
 */
export function readTrees(
  p: Project,
  ctx: TreeReadContext,
  target: TreeTarget,
): TreeEntry[] {
  const entries: TreeEntry[] = [];
  for (const root of rootsOf(p, target)) {
    const entry = entryOf(p, ctx, root);
    if (entry !== null) entries.push(entry);
  }
  return entries;
}
