import { z } from 'zod';
import { canEditImagePlacement, canEditMarkingGeometry } from './locks';
import { reconcilePerspectives } from './perspectiveReconcile';
import { projectIndex } from './projectIndex';
import { isRecord } from './refs';
import type { Change } from './proposal';
import type { PatchProblem, PatchProblemCode } from './proposalApply';
import type { JsonValue, Perspective, PerspectiveItem, Project } from './types';

// Perspectives in a proposal (stage #2802, formatVersion 17): the `perspective` change entity. Only
// `id`, `name` and `items` belong to the proposal; `hiddenLayers` (and anything else a stored
// perspective may have) is never compared, written or carried. This module owns the value, the
// `items.<rootId>` field, the reader's schemas and header check, the diff against what
// reconciliation already explains, the apply step, the issue mapping and the lock check. The other
// proposal modules call it, and it only imports types from them (no runtime cycle).

/** Prefix of the field that holds one root's place in a perspective: `items.<rootId>`. */
export const PERSPECTIVE_ITEMS_PREFIX = 'items.';

/** The root id of an `items.<rootId>` field; `null` for any other field or an empty root id. */
export function perspectiveItemRoot(field: string | null): string | null {
  if (field === null || !field.startsWith(PERSPECTIVE_ITEMS_PREFIX)) return null;
  const root = field.slice(PERSPECTIVE_ITEMS_PREFIX.length);
  return root === '' ? null : root;
}

/** Does any change carry a perspective (formatVersion 17)? */
export function usesPerspectives(changes: readonly Change[]): boolean {
  return changes.some((c) => c.entity === 'perspective');
}

const byRoot = (a: PerspectiveItem, b: PerspectiveItem): number =>
  a.root < b.root ? -1 : a.root > b.root ? 1 : 0;

/** The value of a perspective in a proposal: `{ id, name, items }`, the items sorted by `root`. */
export function perspectiveValue(x: Perspective): JsonValue {
  const items = [...x.items].sort(byRoot).map((i) => ({ root: i.root, x: i.x, y: i.y }));
  return { id: x.id, name: x.name, items };
}

const entryOf = (item: PerspectiveItem | undefined): JsonValue =>
  item === undefined ? null : { x: item.x, y: item.y };

// ---------------------------------------------------------------------------
// Reader: schemas and header

const name = z.string().trim().min(1, 'cannot be empty');
const id = z.string().min(1, 'cannot be empty');
const entry = z.object({ x: z.number(), y: z.number() }).strict();

const createValue = z.object({ id, name }).strict();
const removeValue = z
  .object({
    id,
    name,
    items: z.array(z.object({ root: id, x: z.number(), y: z.number() }).strict()),
  })
  .strict();

/** Schema of the whole value of a creation (`{ id, name }`) or removal (`{ id, name, items }`). */
export function perspectiveWholeSchema(kind: Change['kind']): z.ZodType {
  return kind === 'remove' ? removeValue : createValue;
}

/** Schema of the value of the `field` of a perspective; `null` if it is not a field of it. */
export function perspectiveFieldSchema(field: string): z.ZodType | null {
  if (field === 'name') return name;
  return perspectiveItemRoot(field) === null ? null : entry.nullable();
}

type Header = Pick<Change, 'kind' | 'entityId' | 'imageId' | 'markingId' | 'field'>;
type Add = (path: (string | number)[], message: string) => void;

/** Rules of `imageId` and `markingId` of a perspective change (the other entities' stay in the schema). */
export function checkPerspectiveHeader(c: Header, add: Add): void {
  const root = c.kind === 'update' ? perspectiveItemRoot(c.field) : null;
  if (root !== null) {
    const issue = itemsHeaderIssue(c, root);
    if (issue !== null) add(issue.path, issue.message);
  } else if (c.imageId !== null || c.markingId !== null) {
    add(['imageId'], 'project changes have neither imageId nor markingId');
  }
}

/** An `items.<root>` change sits at its root's level: exactly one of `imageId` and `markingId`, equal to the root. */
function itemsHeaderIssue(
  c: Header,
  root: string,
): { path: string[]; message: string } | null {
  if (c.imageId !== null && c.markingId !== null) {
    return {
      path: ['markingId'],
      message: 'an items change has imageId or markingId, not both',
    };
  }
  if (c.imageId === null && c.markingId === null) {
    return {
      path: ['imageId'],
      message: 'required: imageId (a container root) or markingId (a marking root)',
    };
  }
  if ((c.imageId ?? c.markingId) === root) return null;
  return {
    path: [c.imageId === null ? 'markingId' : 'imageId'],
    message: `must be "${root}"`,
  };
}

// ---------------------------------------------------------------------------
// Values and references

/** The current value of a perspective change: the whole value, the name or one root's entry. */
export function currentPerspectiveValue(
  p: Project,
  c: Pick<Change, 'kind' | 'entityId' | 'field'>,
): JsonValue | undefined {
  const x = p.perspectives.find((q) => q.id === c.entityId);
  if (x === undefined) return undefined;
  if (c.kind !== 'update' || c.field === null) return perspectiveValue(x);
  if (c.field === 'name') return x.name;
  const root = perspectiveItemRoot(c.field);
  return root === null ? undefined : entryOf(x.items.find((i) => i.root === root));
}

/** The root an `items.<rootId>` change places, by its header: a container or a marking. */
export function perspectiveRootRef(
  c: Pick<Change, 'field' | 'imageId' | 'markingId'>,
): { readonly entity: 'image' | 'marking'; readonly id: string } | null {
  const root = perspectiveItemRoot(c.field);
  if (root === null) return null;
  if (c.imageId !== null) return { entity: 'image', id: root };
  return c.markingId !== null ? { entity: 'marking', id: root } : null;
}

// ---------------------------------------------------------------------------
// Diff

type Draft = Omit<Change, 'id'>;

/** Header of the changes of one perspective: its level is the root's for an `items.<rootId>` change. */
function headerOf(
  perspectiveId: string,
  root: string | null,
  atContainer: boolean,
): Pick<Draft, 'entity' | 'entityId' | 'imageId' | 'markingId'> {
  return {
    entity: 'perspective',
    entityId: perspectiveId,
    imageId: root !== null && atContainer ? root : null,
    markingId: root !== null && !atContainer ? root : null,
  };
}

function itemChange(
  project: Project,
  x: Perspective,
  root: string,
  from: JsonValue,
  to: JsonValue,
): Draft {
  const atContainer = projectIndex(project).containers.has(root);
  return {
    ...headerOf(x.id, root, atContainer),
    kind: 'update',
    field: PERSPECTIVE_ITEMS_PREFIX + root,
    from,
    to,
  };
}

const sameEntry = (a: PerspectiveItem | undefined, b: PerspectiveItem): boolean =>
  a !== undefined && a.x === b.x && a.y === b.y;

/**
 * The `items.<rootId>` changes of a perspective that exists on both sides: first the roots of
 * `after` (in its order) whose entry differs from `expected` (what reconciliation alone leaves),
 * then the roots that left (in the order of `expected`).
 */
function itemChanges(
  after: Project,
  before: Perspective | undefined,
  expected: Perspective | undefined,
  next: Perspective,
): Draft[] {
  const was = new Map((before?.items ?? []).map((i) => [i.root, i]));
  const wanted = new Map((expected?.items ?? []).map((i) => [i.root, i]));
  const kept = new Set(next.items.map((i) => i.root));
  const placed = next.items
    .filter((item) => !sameEntry(wanted.get(item.root), item))
    .map((item) =>
      itemChange(after, next, item.root, entryOf(was.get(item.root)), entryOf(item)),
    );
  const left = (expected?.items ?? [])
    .filter((item) => !kept.has(item.root))
    .map((item) => itemChange(after, next, item.root, entryOf(was.get(item.root)), null));
  return [...placed, ...left];
}

function changesOfExisting(
  after: Project,
  before: Perspective,
  expected: Perspective | undefined,
  next: Perspective,
): Draft[] {
  const out: Draft[] = [];
  if (before.name !== next.name) {
    out.push({
      ...headerOf(next.id, null, false),
      kind: 'update',
      field: 'name',
      from: before.name,
      to: next.name,
    });
  }
  return [...out, ...itemChanges(after, before, expected, next)];
}

/** Creation of a perspective: `{ id, name }` and one send per root. */
function changesOfCreated(after: Project, next: Perspective): Draft[] {
  const out: Draft[] = [
    {
      ...headerOf(next.id, null, false),
      kind: 'create',
      field: null,
      from: null,
      to: { id: next.id, name: next.name },
    },
  ];
  for (const item of next.items) {
    out.push(itemChange(after, next, item.root, null, entryOf(item)));
  }
  return out;
}

/**
 * The perspective changes between `base` and `after`: only what reconciliation does not explain
 * (a root the batch deletes or wraps gives none). Created perspectives in the order of `after`
 * (a creation, then one send per root), the ones that exist on both sides with their `name` and
 * `items.<rootId>` changes, and the removed ones at the end. `hiddenLayers` is never compared.
 */
export function perspectiveChanges(base: Project, after: Project): Draft[] {
  if (base.perspectives.length === 0 && after.perspectives.length === 0) return [];
  const expected = reconcilePerspectives(base, {
    ...after,
    perspectives: base.perspectives,
    arrivals: base.arrivals,
  });
  const baseById = new Map(base.perspectives.map((x) => [x.id, x]));
  const expectedById = new Map(expected.perspectives.map((x) => [x.id, x]));
  const afterIds = new Set(after.perspectives.map((x) => x.id));
  const out: Draft[] = [];
  for (const next of after.perspectives) {
    const before = baseById.get(next.id);
    if (before === undefined) out.push(...changesOfCreated(after, next));
    else out.push(...changesOfExisting(after, before, expectedById.get(next.id), next));
  }
  for (const gone of base.perspectives) {
    if (afterIds.has(gone.id)) continue;
    out.push({
      ...headerOf(gone.id, null, false),
      kind: 'remove',
      field: null,
      from: perspectiveValue(gone),
      to: null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Apply

type Step = { readonly list: readonly Perspective[] } | PatchProblemCode;

const entryOfValue = (value: JsonValue): { x: number; y: number } | null => {
  if (!isRecord(value)) return null;
  const { x, y } = value;
  return typeof x === 'number' && typeof y === 'number' ? { x, y } : null;
};

function created(list: readonly Perspective[], c: Change): Step {
  if (list.some((x) => x.id === c.entityId)) return 'entity-exists';
  const to = c.to;
  if (!isRecord(to) || typeof to.name !== 'string') return 'field-mismatch';
  const name = to.name.trim();
  if (name === '') return 'field-mismatch';
  const next: Perspective = {
    id: c.entityId,
    name,
    hiddenLayers: [],
    items: [],
  };
  return { list: [...list, next] };
}

function withItem(x: Perspective, root: string, value: JsonValue): Perspective | null {
  if (value === null) return { ...x, items: x.items.filter((i) => i.root !== root) };
  const at = entryOfValue(value);
  if (at === null) return null;
  const item = { root, ...at };
  const has = x.items.some((i) => i.root === root);
  return {
    ...x,
    items: has ? x.items.map((i) => (i.root === root ? item : i)) : [...x.items, item],
  };
}

/** A rename stores the trimmed name, like `renamePerspective`; a blank one is refused. */
function renamed(x: Perspective, value: JsonValue): Perspective | null {
  const name = typeof value === 'string' ? value.trim() : '';
  return name === '' ? null : { ...x, name };
}

function updated(list: readonly Perspective[], c: Change): Step {
  const current = list.find((x) => x.id === c.entityId);
  if (current === undefined) return 'entity-missing';
  const root = perspectiveItemRoot(c.field);
  let next: Perspective | null = null;
  if (c.field === 'name') next = renamed(current, c.to);
  else if (root !== null) next = withItem(current, root, c.to);
  if (next === null) return 'field-mismatch';
  const result = next;
  return { list: list.map((x) => (x === current ? result : x)) };
}

function step(list: readonly Perspective[], c: Change): Step {
  if (c.kind === 'create') return created(list, c);
  if (c.kind === 'remove') return { list: list.filter((x) => x.id !== c.entityId) };
  return updated(list, c);
}

/**
 * Applies the perspective changes, in the order given, to the project's "For everyone"
 * perspectives (after the reconciliation): creation appends `{ id, name, hiddenLayers: [], items: [] }`,
 * removal deletes (an absent one does nothing), `name` renames, `items.<rootId>` replaces, appends
 * or removes that root's entry. The perspectives no change names are untouched.
 */
export function applyPerspectiveChanges(
  p: Project,
  changes: readonly Change[],
): { readonly project: Project; readonly problems: readonly PatchProblem[] } {
  const problems: PatchProblem[] = [];
  let list: readonly Perspective[] = p.perspectives;
  for (const c of changes) {
    if (c.entity !== 'perspective') continue;
    const result = step(list, c);
    if (typeof result === 'string') problems.push({ code: result, changeId: c.id });
    else list = result.list;
  }
  return list === p.perspectives
    ? { project: p, problems }
    : { project: { ...p, perspectives: list }, problems };
}

// ---------------------------------------------------------------------------
// Validation of the accepted set

export const PERSPECTIVE_ISSUES: ReadonlySet<string> = new Set([
  'perspective-root-not-root',
  'perspective-root-missing',
  'perspective-duplicate-name',
]);

/** The wrappers of a root (its parent, the parent's parent, ...) in `p`: what has to change for it to be a root. */
export function wrapperIds(p: Project, root: string): string[] {
  const index = projectIndex(p);
  const out: string[] = [];
  let at = (index.markings.get(root) ?? index.containers.get(root))?.parentId ?? null;
  while (at !== null && !out.includes(at)) {
    out.push(at);
    at = index.markings.get(at)?.parentId ?? null;
  }
  return out;
}

/**
 * The changes behind a perspective invariant: the accepted ones to fix and the undecided that could
 * (for a root that is not one, the changes of the root and of the `wrappers` that hold it).
 */
export function perspectiveIssueChanges(
  issue: { readonly code: string; readonly id: string; readonly otherId?: string },
  unapplied: readonly Change[],
  decided: (c: Change) => boolean,
  accepted: (c: Change) => boolean,
  wrappers: readonly string[] = [],
): { changeIds: string[]; related: string[] } {
  const root = issue.otherId ?? '';
  const sent = (c: Change) =>
    c.entity === 'perspective' &&
    c.entityId === issue.id &&
    c.field === PERSPECTIVE_ITEMS_PREFIX + root;
  const named = (c: Change) =>
    c.entity === 'perspective' &&
    (c.entityId === issue.id || c.entityId === root) &&
    (c.kind === 'create' || c.field === 'name');
  if (issue.code === 'perspective-duplicate-name') {
    const set = unapplied.filter(named);
    return {
      changeIds: set.filter(accepted).map((c) => c.id),
      related: set.filter((c) => !decided(c)).map((c) => c.id),
    };
  }
  return {
    changeIds: unapplied.filter((c) => sent(c) && accepted(c)).map((c) => c.id),
    related: unapplied
      .filter(
        (c) => (c.entityId === root || wrappers.includes(c.entityId)) && !decided(c),
      )
      .map((c) => c.id),
  };
}

// ---------------------------------------------------------------------------
// Locks

/**
 * Does the change move (`{x,y} → {x,y}`) a root that is locked now? A send or a removal never
 * carries the warning (the lock follows the app: it blocks moving a root in a perspective).
 */
export function perspectiveMoveLocked(c: Change, project: Project): boolean {
  const root =
    c.entity === 'perspective' && c.kind === 'update'
      ? perspectiveItemRoot(c.field)
      : null;
  if (root === null || entryOfValue(c.from) === null || entryOfValue(c.to) === null) {
    return false;
  }
  const index = projectIndex(project);
  if (index.containers.has(root)) return !canEditImagePlacement(project, root);
  return index.markings.has(root) && !canEditMarkingGeometry(project, root);
}
