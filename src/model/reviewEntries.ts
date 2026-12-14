import type { Change, ChangeEntity, Proposal } from './proposal';
import type { Project } from './types';

// The entries of a review (stage #5229, RV2, D3 and D21): one entry per item. A marking and its
// annotations / materialized part are one entry named after the item; they split only when one side
// alone changes (an annotation of a marking that is not itself in the proposal). Every other entity is
// one entry per id. An entry's kind is Novo (created), Removido (removed) or Alterado (anything else).
// Pure: the Changes window, the review tree and the History commit row count and list entries; the
// decision counters of an agent proposal keep counting changes (what is decided).

export type EntryKind = 'new' | 'changed' | 'removed';

export interface ReviewEntry {
  /** `item:<markingId>`, `annotation:<id>` or `<entity>:<id>`: unique in the review. */
  readonly key: string;
  /** `marking` / `arrow` for an item entry; otherwise the entity of its changes. */
  readonly entity: ChangeEntity;
  readonly entityId: string;
  /** The item the entry is about (an item entry, or an annotation that sits on a marking). */
  readonly markingId: string | null;
  readonly imageId: string | null;
  readonly kind: EntryKind;
  /** The ids of its changes, in the proposal's order. */
  readonly changeIds: readonly string[];
}

type Draft = {
  key: string;
  entity: ChangeEntity;
  entityId: string;
  markingId: string | null;
  imageId: string | null;
  kinds: Set<Change['kind']>;
  /** The kind of the item's own change (marking / arrow), which decides an item entry. */
  own: Change['kind'] | null;
  changeIds: string[];
};

const ITEM_ENTITIES: ReadonlySet<ChangeEntity> = new Set(['marking', 'arrow']);

/** The marking ids that have a change of their own (marking / arrow): their annotations and the like join them. */
function itemIds(changes: readonly Change[]): Set<string> {
  const items = new Set<string>();
  for (const c of changes) {
    if (ITEM_ENTITIES.has(c.entity) && c.markingId !== null) items.add(c.markingId);
  }
  return items;
}

function newDraft(c: Change, key: string, onItem: boolean): Draft {
  const isItem = ITEM_ENTITIES.has(c.entity) && c.markingId !== null;
  return {
    key,
    entity: onItem && !isItem ? 'marking' : c.entity,
    entityId: onItem ? (c.markingId as string) : c.entityId,
    markingId: c.markingId,
    imageId: c.imageId,
    kinds: new Set(),
    own: null,
    changeIds: [],
  };
}

/** The entries of a proposal (or of any list of changes), in the order of the first change of each. */
export function reviewEntries(p: Pick<Proposal, 'changes'>): readonly ReviewEntry[] {
  const items = itemIds(p.changes);
  const drafts = new Map<string, Draft>();
  for (const c of p.changes) {
    const onItem = c.markingId !== null && items.has(c.markingId);
    const key = onItem ? `item:${c.markingId}` : `${c.entity}:${c.entityId}`;
    const d = drafts.get(key) ?? newDraft(c, key, onItem);
    drafts.set(key, d);
    if (ITEM_ENTITIES.has(c.entity) && c.markingId !== null) {
      d.entity = c.entity;
      d.own = c.kind;
    }
    d.kinds.add(c.kind);
    d.changeIds.push(c.id);
  }
  return [...drafts.values()].map(finish);
}

function finish(d: Draft): ReviewEntry {
  return {
    key: d.key,
    entity: d.entity,
    entityId: d.entityId,
    markingId: d.markingId,
    imageId: d.imageId,
    kind: kindOf(d),
    changeIds: d.changeIds,
  };
}

/** An item entry follows its marking's own change; the others follow their changes (a create or a remove wins). */
function kindOf(d: Draft): EntryKind {
  const basis =
    d.own ??
    (d.kinds.has('create') ? 'create' : d.kinds.has('remove') ? 'remove' : 'update');
  return basis === 'create' ? 'new' : basis === 'remove' ? 'removed' : 'changed';
}

/** The entry of each change, by change id. */
export function entryOfChange(
  p: Pick<Proposal, 'changes'>,
): ReadonlyMap<string, ReviewEntry> {
  const out = new Map<string, ReviewEntry>();
  for (const e of reviewEntries(p)) for (const id of e.changeIds) out.set(id, e);
  return out;
}

/** How many entries a list of changes makes (the count the lists and the History commit row show). */
export function entryCount(p: Pick<Proposal, 'changes'>): number {
  return reviewEntries(p).length;
}

const SET_LABELS = new WeakMap<Project, ReadonlyMap<string, string>>();

function typeSetLabels(
  type: {
    readonly fields: readonly {
      type: string;
      set?: string;
      key: string;
      label?: string;
    }[];
  },
  labels: Map<string, string>,
): void {
  for (const f of type.fields) {
    if (f.type === 'tagSet' && f.set !== undefined && !labels.has(f.set)) {
      labels.set(f.set, f.label ?? f.key);
    }
  }
}

/** The label of each tag set, taken from the `tagSet` field that cites it (label, else field key). */
function setLabelsOf(p: Project): ReadonlyMap<string, string> {
  const cached = SET_LABELS.get(p);
  if (cached) return cached;
  const labels = new Map<string, string>();
  for (const s of p.specializations) {
    for (const layer of s.spec?.layers ?? []) {
      for (const type of layer.annotationTypes) typeSetLabels(type, labels);
    }
  }
  SET_LABELS.set(p, labels);
  return labels;
}

/**
 * The name a row shows for a tag set (D22): the label of its field in the specialization ("Tags"),
 * never the set id; the id shows only when no field cites the set.
 */
export function tagSetLabel(p: Project, set: string): string {
  return setLabelsOf(p).get(set) ?? set;
}
