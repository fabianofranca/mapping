import { t } from '../../i18n';
import {
  entryOfChange,
  reviewEntries,
  type Change,
  type ChangeType,
  type EntryKind,
  type Project,
  type ProposalDecisions,
  type ReviewEntry,
} from '../../model';
import type { PageChanges } from '../../store/changePages';
import type { ChangeCounts } from '../../store/gitHistory';
import type { HistorySource, HistoryTarget } from '../../store/historySession';
import {
  changePageName,
  changeSummary,
  changeTitle,
  imageName,
  markingName,
  pageName,
  type ReviewNames,
} from '../review/changeText';
import { joinParts } from '../review/format';
import { commitSummary } from './commitSummary';

// The rows of the Changes window (stage #4338, HC4, decisions 19 and 20) and the texts of its
// header. Pure: the window hands in the review's names, the changes by page and the collapsed
// groups, and draws what comes back.

/** The key of the group of the changes that have no page. */
export const OTHER_KEY = 'other:';
/** The key of the canvas group inside a page. */
const CANVAS = 'canvas';
/** The key of the Conflicts group of a merge review, above the pages. */
export const CONFLICTS_KEY = 'conflicts:';
/** The key of the "Coming in directly" group of a merge review set on All (stage #5229, RV8, D9). */
export const INCOMING_KEY = 'incoming:';

/**
 * The state of a row of a merge review (stage #5229, RV6, D13, D37): the side its conflicts took
 * (`ours` is rejected, `theirs` is accepted, `edited` is accepted with its own value), `none` when one
 * still has no side, `mixed` when they differ.
 */
export type MergeSide = 'none' | 'ours' | 'theirs' | 'edited' | 'mixed';

/** What a merge review hands in: the changes that wait for a side (every one of a merge proposal) and what was decided. */
export interface MergeStates {
  readonly conflictIds: ReadonlySet<string>;
  readonly decisions: ProposalDecisions;
}

const SIDE_OF = { accepted: 'theirs', rejected: 'ours' } as const;

/**
 * The state of a row from the ids of the changes under it: only those in `conflictIds` count. `null` with none
 * of them under the row; `none` as soon as one lacks a side; the common side, or `mixed` when they differ.
 */
export function mergeSideOf(
  ids: readonly string[],
  merge: MergeStates,
): MergeSide | null {
  const sides = new Set<MergeSide>();
  for (const id of ids) {
    if (!merge.conflictIds.has(id)) continue;
    const decision = merge.decisions[id];
    if (decision === undefined) sides.add('none');
    else if (decision.value !== undefined) sides.add('edited');
    else sides.add(SIDE_OF[decision.state]);
  }
  if (sides.size === 0) return null;
  if (sides.has('none')) return 'none';
  return sides.size === 1 ? ([...sides][0] ?? 'none') : 'mixed';
}

/** The decision of a row of a restore review (stage #5731, decision 39). */
export type DecisionState = 'undecided' | 'accepted' | 'rejected' | 'mixed';

/** The state of a row from the ids of the changes under it: `mixed` when they differ. */
export function decisionStateOf(
  ids: readonly string[],
  decisions: ProposalDecisions,
): DecisionState {
  const states = new Set<DecisionState>(
    ids.map((id) => decisions[id]?.state ?? 'undecided'),
  );
  return states.size > 1 ? 'mixed' : ([...states][0] ?? 'undecided');
}

/** The word of a decision badge: Undecided, Accepted, Rejected or Mixed. */
export function decisionStateText(state: DecisionState): string {
  return t(`history.changes.decision.${state}`);
}

/** The word of a state badge: No side, Ours, Theirs, Edited or Mixed. */
export function mergeSideText(side: MergeSide): string {
  return t(`history.changes.side.${side}`);
}

export interface PageRow {
  readonly kind: 'page';
  readonly key: string;
  readonly depth: 0;
  /** The page's id; `null` for **Other changes**. */
  readonly pageId: string | null;
  readonly name: string;
  readonly count: number;
  /** The proposed project lacks the page: it is listed after the others, with the tag. */
  readonly deleted: boolean;
  readonly expanded: boolean;
  /** A merge review only: the state of the conflicts under the page. */
  readonly side?: MergeSide;
  /** A restore review only: the decision of the changes under the page. */
  readonly state?: DecisionState;
}

export interface ContainerRow {
  readonly kind: 'container';
  readonly key: string;
  readonly depth: 1;
  readonly pageId: string | null;
  readonly name: string;
  readonly count: number;
  readonly expanded: boolean;
  readonly side?: MergeSide;
  readonly state?: DecisionState;
}

/** The group of the conflicting entries of a merge review (D15), above the pages. */
export interface ConflictsRow {
  readonly kind: 'conflicts';
  readonly key: string;
  readonly depth: 0;
  readonly name: string;
  readonly count: number;
  readonly expanded: boolean;
  readonly side?: MergeSide;
  /** Never set: a merge review has sides, not decisions. */
  readonly state?: DecisionState;
}

/** The group of what a merge brings in with no conflict (RV8, D9), read only. */
export interface IncomingRow {
  readonly kind: 'incoming';
  readonly key: string;
  readonly depth: 0;
  readonly name: string;
  readonly count: number;
  readonly expanded: boolean;
  /** Never set: the group is read only and has no side. */
  readonly side?: MergeSide;
  readonly state?: DecisionState;
}

export interface ChangeRow {
  readonly kind: 'change';
  /** Unique in the list: a move between pages is one change under two pages. */
  readonly key: string;
  readonly depth: 1 | 2;
  readonly changeId: string;
  /** The page group the row sits under; `null` under **Other changes**. */
  readonly pageId: string | null;
  readonly deleted: boolean;
  /** The change is the page's own (created, renamed, moved, removed): the row opens the page. */
  readonly pageChange: boolean;
  readonly type: ChangeType | null;
  /** The entry the row stands for (D3, D21): its kind decides the badge. */
  readonly entryKind: EntryKind;
  /** Every change of the entry, in the proposal's order; `changeId` is the first. */
  readonly changeIds: readonly string[];
  /** The row is an item (marking or arrow): a click selects it. Any other row expands Before / After inline. */
  readonly isItem: boolean;
  /** One line: `joinParts([changeTitle, changeSummary])`. */
  readonly text: string;
  /** A merge review only: the side of the entry's conflicts; absent when none conflicts. */
  readonly side?: MergeSide;
  /** A restore review only: the entry's decision. */
  readonly state?: DecisionState;
  /** The marking or arrow of an item row. */
  readonly itemId?: string;
  /** A merge review only, which has no page tree (stage #5731): "Page › Container", "Page" or "Project". */
  readonly place?: string;
  /** A row of "Coming in directly" (RV8): the changes of its entry, the item it is about and no decision. */
  readonly incoming?: {
    readonly changes: readonly Change[];
    readonly markingId: string | null;
    readonly entity: ReviewEntry['entity'];
    /** The names the expanded panel reads (a removed item's name is in HEAD, not in the merged project). */
    readonly names: ReviewNames;
  };
}

export type ChangesRow = PageRow | ContainerRow | ConflictsRow | IncomingRow | ChangeRow;

/** What a merge brings in with no conflict, for the "Coming in directly" group: HEAD's project and the changes (D30). */
export interface IncomingSection {
  readonly head: Project;
  readonly changes: readonly Change[];
}

export interface ChangesRowsInput {
  readonly names: ReviewNames;
  /** `review.derived.changePages`. */
  readonly pages: PageChanges;
  /** The project the diff leaves, with every change (`review.derived.fullPreview`). */
  readonly proposed: Project | null;
  /** The kind of each change (`review.derived.changeTypes`). */
  readonly types: ReadonlyMap<string, ChangeType>;
  /** Keys of the collapsed page and container rows. */
  readonly collapsed: ReadonlySet<string>;
  /** A merge review: the conflicts and decisions, for the Conflicts group and the state badges. */
  readonly merge?: MergeStates;
  /** A restore review: the decisions, for the badge of every row of the page tree. */
  readonly restore?: ProposalDecisions;
  /** A merge review set on All: what comes in directly, listed after the Conflicts group (read only). */
  readonly incoming?: IncomingSection;
}

interface PageGroup {
  readonly key: string;
  readonly pageId: string | null;
  readonly name: string;
  readonly deleted: boolean;
  readonly ids: readonly string[];
}

/** The pages with changes, in the proposed project's order, then the deleted ones, then Other. */
function pageGroups(input: ChangesRowsInput): readonly PageGroup[] {
  const { names, pages, proposed } = input;
  const kept = (proposed ?? names.current).pages;
  const keptIds = new Set(kept.map((p) => p.id));
  const gone = names.current.pages.filter((p) => !keptIds.has(p.id));
  const listed = new Set([...keptIds, ...gone.map((p) => p.id)]);
  const unknown = [...pages.byPage.keys()].filter((id) => !listed.has(id));
  const groups: PageGroup[] = [];
  const add = (id: string, deleted: boolean) => {
    const ids = pages.byPage.get(id);
    if (ids === undefined || ids.length === 0) return;
    groups.push({
      key: `page:${id}`,
      pageId: id,
      name: pageName(names, id, !deleted) ?? id,
      deleted,
      ids,
    });
  };
  for (const page of kept) add(page.id, false);
  for (const page of gone) add(page.id, true);
  for (const id of unknown) add(id, false);
  if (pages.other.length > 0) {
    groups.push({
      key: OTHER_KEY,
      pageId: null,
      name: t('history.changes.other'),
      deleted: false,
      ids: pages.other,
    });
  }
  return groups;
}

/** The container a change sits in: its image, the canvas, or `null` for the page's own changes. */
function containerOf(c: Change): string | null {
  if (c.imageId !== null) return c.imageId;
  return c.markingId !== null ? CANVAS : null;
}

function entryText(input: ChangesRowsInput, c: Change, entry: ReviewEntry): string {
  const { names } = input;
  if (entry.changeIds.length === 1) {
    return joinParts([changeTitle(names, c), changeSummary(names, c)]);
  }
  const head =
    entry.markingId !== null && (entry.entity === 'marking' || entry.entity === 'arrow')
      ? markingName(names, entry.markingId, 'after')
      : changeTitle(names, c);
  return joinParts([head, changesCountText(entry.changeIds.length)]);
}

/**
 * Where a merge row's change is (stage #5731, decision 43), after the merge: `names.preview` is the
 * merged side, and what it no longer has keeps its old name from `names.current`.
 */
function placeOf(names: ReviewNames, c: Change): string {
  // A move between pages is placed where the item ends up.
  const page =
    c.entity === 'page'
      ? pageName(names, c.entityId, true)
      : changePageName(names, c.field === 'page' ? { ...c, field: null } : c);
  if (page === null) return t('review.level.project');
  if (c.imageId === null || c.entity === 'page') return page;
  // `imageName` reads `current` first: the merged side goes there.
  const merged = names.preview ?? names.current;
  const container = imageName(
    { ...names, current: merged, preview: names.current },
    c.imageId,
  );
  return t('history.changes.place', { page, container });
}

/** The `side` field of a row over `ids`, or nothing outside a merge review (or with no conflict under it). */
function sideOf(
  input: ChangesRowsInput,
  ids: readonly string[],
): { readonly side?: MergeSide } {
  const side = input.merge ? mergeSideOf(ids, input.merge) : null;
  return side === null ? {} : { side };
}

/** The `state` field of a row over `ids`, only in a restore review. */
function stateOf(
  input: ChangesRowsInput,
  ids: readonly string[],
): { readonly state?: DecisionState } {
  return input.restore ? { state: decisionStateOf(ids, input.restore) } : {};
}

function changeRow(
  group: PageGroup,
  c: Change,
  entry: ReviewEntry,
  depth: 1 | 2,
  input: ChangesRowsInput,
): ChangeRow {
  return {
    kind: 'change',
    key: `change:${group.key}:${c.id}`,
    depth,
    changeId: c.id,
    pageId: group.pageId,
    deleted: group.deleted,
    pageChange: c.entity === 'page',
    type: input.types.get(c.id) ?? null,
    entryKind: entry.kind,
    changeIds: entry.changeIds,
    isItem: entry.entity === 'marking' || entry.entity === 'arrow',
    text: entryText(input, c, entry),
    ...(entry.markingId !== null ? { itemId: entry.markingId } : {}),
    ...sideOf(input, entry.changeIds),
    ...stateOf(input, entry.changeIds),
  };
}

/** Buckets a page's changes: its own, then by container in the order each first appears. */
function bucket(
  group: PageGroup,
  byId: ReadonlyMap<string, Change>,
  entries: ReadonlyMap<string, ReviewEntry>,
) {
  const own: Change[] = [];
  const containers = new Map<string, Change[]>();
  // One row per entry (D3): the entry's first change in the group stands for it.
  const seen = new Set<string>();
  for (const id of group.ids) {
    const c = byId.get(id);
    if (c === undefined) continue;
    const key = entries.get(id)?.key ?? id;
    if (seen.has(key)) continue;
    seen.add(key);
    const at = containerOf(c);
    if (at === null) own.push(c);
    else if (containers.has(at)) containers.get(at)?.push(c);
    else containers.set(at, [c]);
  }
  // The canvas group comes after the containers.
  const canvas = containers.get(CANVAS);
  containers.delete(CANVAS);
  if (canvas) containers.set(CANVAS, canvas);
  return { own, containers };
}

/**
 * The Conflicts group of a merge review: its row, then one row per entry of the merge proposal (D15).
 * Every one is listed, a live conflict or not: there is no page tree to hold the others.
 */
function conflictRows(
  input: ChangesRowsInput,
  entries: ReadonlyMap<string, ReviewEntry>,
): readonly ChangesRow[] {
  const names = { ...input.names, preview: input.proposed ?? input.names.preview };
  const group: PageGroup = {
    key: CONFLICTS_KEY,
    pageId: null,
    name: t('history.changes.conflicts'),
    deleted: false,
    ids: [],
  };
  const seen = new Set<string>();
  const rows: ChangeRow[] = [];
  for (const c of input.names.proposal.changes) {
    const entry = entries.get(c.id);
    if (!entry || seen.has(entry.key)) continue;
    seen.add(entry.key);
    rows.push({ ...changeRow(group, c, entry, 1, input), place: placeOf(names, c) });
  }
  if (rows.length === 0) return [];
  const expanded = !input.collapsed.has(CONFLICTS_KEY);
  const head: ConflictsRow = {
    kind: 'conflicts',
    key: CONFLICTS_KEY,
    depth: 0,
    name: group.name,
    count: rows.length,
    expanded,
    ...sideOf(
      input,
      rows.flatMap((r) => r.changeIds),
    ),
  };
  return expanded ? [head, ...rows] : [head];
}

/** The "Coming in directly" group of a merge review set on All: its row, then one read-only row per incoming entry (D9, D30). */
function incomingRows(input: ChangesRowsInput): readonly ChangesRow[] {
  const section = input.incoming;
  if (!section || section.changes.length === 0) return [];
  // The names of a removed item come from HEAD; the others from the merged project.
  const names: ReviewNames = {
    current: section.head,
    preview: input.names.current,
    proposal: { ...input.names.proposal, changes: section.changes },
  };
  const own = { ...input, names, merge: undefined };
  const byId = new Map(section.changes.map((c) => [c.id, c]));
  const rows: ChangeRow[] = [];
  for (const entry of reviewEntries({ changes: section.changes })) {
    const c = byId.get(entry.changeIds[0] ?? '');
    if (c === undefined) continue;
    const item = entry.entity === 'marking' || entry.entity === 'arrow';
    rows.push({
      kind: 'change',
      key: `${INCOMING_KEY}${entry.key}`,
      depth: 1,
      changeId: c.id,
      pageId: null,
      deleted: false,
      pageChange: false,
      type: null,
      entryKind: entry.kind,
      changeIds: entry.changeIds,
      // A removed item is not on the canvas: its row opens Before / After in place.
      isItem: item && entry.kind !== 'removed',
      text: entryText(own, c, entry),
      place: placeOf(names, c),
      incoming: {
        changes: entry.changeIds.flatMap((id) => byId.get(id) ?? []),
        markingId: entry.markingId,
        entity: entry.entity,
        names,
      },
    });
  }
  const expanded = !input.collapsed.has(INCOMING_KEY);
  const head: IncomingRow = {
    kind: 'incoming',
    key: INCOMING_KEY,
    depth: 0,
    name: t('history.changes.incoming'),
    count: rows.length,
    expanded,
  };
  return expanded ? [head, ...rows] : [head];
}

/** The changes of every entry under a container: the ids its state is read from. */
function idsOfEntries(
  changes: readonly Change[],
  entries: ReadonlyMap<string, ReviewEntry>,
): readonly string[] {
  return changes.flatMap((c) => entries.get(c.id)?.changeIds ?? [c.id]);
}

/**
 * The flat rows of the list. A merge review has only its two groups (stage #5731, decision 42): every
 * change once, with its place. Any other view is the tree: a page row, the page's own changes, then
 * each container with its changes (the canvas last). A collapsed group, page or container hides
 * everything under it.
 */
export function changesRows(input: ChangesRowsInput): readonly ChangesRow[] {
  const entries = entryOfChange(input.names.proposal);
  if (input.merge) return [...conflictRows(input, entries), ...incomingRows(input)];
  return treeRows(input, entries);
}

/** The rows of the page tree. */
function treeRows(
  input: ChangesRowsInput,
  entries: ReadonlyMap<string, ReviewEntry>,
): readonly ChangesRow[] {
  const byId = new Map(input.names.proposal.changes.map((c) => [c.id, c]));
  const rows: ChangesRow[] = [];
  for (const group of pageGroups(input)) {
    const expanded = !input.collapsed.has(group.key);
    rows.push({
      kind: 'page',
      key: group.key,
      depth: 0,
      pageId: group.pageId,
      name: group.name,
      count: new Set(
        group.ids.filter((id) => byId.has(id)).map((id) => entries.get(id)?.key ?? id),
      ).size,
      deleted: group.deleted,
      expanded,
      ...sideOf(input, group.ids),
      ...stateOf(input, group.ids),
    });
    if (!expanded) continue;
    const { own, containers } = bucket(group, byId, entries);
    const rowOf = (c: Change, depth: 1 | 2) => {
      const entry = entries.get(c.id);
      return entry ? changeRow(group, c, entry, depth, input) : null;
    };
    for (const c of own) {
      const row = rowOf(c, 1);
      if (row) rows.push(row);
    }
    for (const [id, changes] of containers) {
      const key = `container:${group.key}:${id}`;
      const open = !input.collapsed.has(key);
      rows.push({
        kind: 'container',
        key,
        depth: 1,
        pageId: group.pageId,
        name: id === CANVAS ? t('review.level.canvas') : imageName(input.names, id),
        count: changes.length,
        expanded: open,
        ...sideOf(input, idsOfEntries(changes, entries)),
        ...stateOf(input, idsOfEntries(changes, entries)),
      });
      if (open) {
        for (const c of changes) {
          const row = rowOf(c, 2);
          if (row) rows.push(row);
        }
      }
    }
  }
  return rows;
}

/** The keys of every page and container row, to collapse all (and to know what can collapse). */
export function groupKeys(rows: readonly ChangesRow[]): readonly string[] {
  return rows.filter((r) => r.kind !== 'change').map((r) => r.key);
}

// ---------------------------------------------------------------------------
// The header (decision 19)

const NO_COUNTS: ChangeCounts = {
  created: 0,
  removed: 0,
  moved: 0,
  changed: 0,
  replaced: 0,
};

/** The counts by kind of the review's entries (D21): Novo is `created`, Removido `removed`, Alterado `changed`. */
export function kindCounts(entries: readonly ReviewEntry[]): ChangeCounts {
  const counts: Record<ChangeType, number> = { ...NO_COUNTS };
  for (const e of entries) {
    counts[e.kind === 'new' ? 'created' : e.kind === 'removed' ? 'removed' : 'changed'] +=
      1;
  }
  return counts;
}

/** "3 changes" or "1 change". */
export function changesCountText(total: number): string {
  return total === 1
    ? t('history.changes.countOne')
    : t('history.changes.count', { count: total });
}

/**
 * The badge of a created item (stage #5229, D18): "New in this commit" when the view is one commit
 * against its parent (or an empty project); "New" in the uncommitted and two-commit comparisons,
 * where the commit is not one.
 */
export function createdBadgeText(target: HistoryTarget): string {
  return t(
    isCommitTarget(target) ? 'history.changes.newInCommit' : 'history.changes.new',
  );
}

/** A single commit against its parent or against nothing: not an uncommitted view, not a pair of commits. */
export function isCommitTarget(target: HistoryTarget): boolean {
  if (target.kind === 'snapshot') return true;
  if (target.after.tree === null) return false;
  return target.before === 'empty' || target.selectFirst === true;
}

/** What a side is called: its hash, or Uncommitted changes for the working copy. */
function sideName(side: HistorySource): string {
  return side.tree === null ? t('history.uncommitted') : side.id;
}

/**
 * What the History view compares, in words; `null` when a commit has no parent to compare with
 * (the window says so with `history.changes.noParent`).
 */
export function comparedText(target: HistoryTarget): string | null {
  if (target.kind === 'snapshot') {
    const { parent } = target;
    if (parent === undefined) return null;
    if (parent === 'empty') {
      return t('history.changes.root', { hash: sideName(target.source) });
    }
    return t('history.changes.commit', {
      hash: sideName(target.source),
      parent: sideName(parent),
    });
  }
  const { before, after } = target;
  // An empty Before side always reads as a root (a root commit, or a pair that starts from nothing).
  if (before === 'empty') return t('history.changes.root', { hash: sideName(after) });
  if (after.tree === null) {
    return t('history.changes.uncommitted', { head: sideName(before) });
  }
  if (target.selectFirst === true) {
    return t('history.changes.commit', {
      hash: sideName(after),
      parent: sideName(before),
    });
  }
  return t('history.changes.pair', { a: sideName(before), b: sideName(after) });
}

/** The header's counts by kind: "2 created, 1 changed", or "No changes". */
export function kindsText(counts: ChangeCounts): string {
  return commitSummary(counts);
}

// ---------------------------------------------------------------------------
// The keys (decision 21)

/** What a key does to the list: move the cursor (a change row is then gone to), or open or close a group. */
export type KeyMove =
  | { readonly kind: 'cursor'; readonly key: string }
  | { readonly kind: 'toggle'; readonly key: string; readonly open: boolean };

const isChange = (row: ChangesRow | undefined): row is ChangeRow =>
  row?.kind === 'change';

/** The change row after (`+1`) or before (`-1`) the position, skipping the groups. */
function neighborChange(
  rows: readonly ChangesRow[],
  from: number,
  step: 1 | -1,
): ChangesRow | undefined {
  for (let i = from + step; i >= 0 && i < rows.length; i += step) {
    const row = rows[i];
    if (isChange(row)) return row;
  }
  return undefined;
}

/** The group a row sits in: the nearest row above it with a smaller depth. */
function parentOf(rows: readonly ChangesRow[], at: number): ChangesRow | undefined {
  const depth = rows[at]?.depth ?? 0;
  for (let i = at - 1; i >= 0; i--) {
    const row = rows[i];
    if (row && row.depth < depth) return row;
  }
  return undefined;
}

function arrowRight(rows: readonly ChangesRow[], at: number): KeyMove | null {
  const row = rows[at];
  if (!row || row.kind === 'change') return null;
  if (!row.expanded) return { kind: 'toggle', key: row.key, open: true };
  const child = rows[at + 1];
  return child && child.depth > row.depth ? { kind: 'cursor', key: child.key } : null;
}

function arrowLeft(rows: readonly ChangesRow[], at: number): KeyMove | null {
  const row = rows[at];
  if (!row) return null;
  if (row.kind !== 'change' && row.expanded) {
    return { kind: 'toggle', key: row.key, open: false };
  }
  const parent = parentOf(rows, at);
  return parent ? { kind: 'cursor', key: parent.key } : null;
}

const goTo = (row: ChangesRow | undefined): KeyMove | null =>
  row ? { kind: 'cursor', key: row.key } : null;

/** Enter and Space: a change is gone to, a group opens or closes. */
function activate(rows: readonly ChangesRow[], at: number): KeyMove | null {
  const row = rows[at];
  if (!row) return null;
  return row.kind === 'change'
    ? { kind: 'cursor', key: row.key }
    : { kind: 'toggle', key: row.key, open: !row.expanded };
}

const KEYS: Readonly<
  Record<string, (rows: readonly ChangesRow[], at: number) => KeyMove | null>
> = {
  ArrowDown: (rows, at) => goTo(neighborChange(rows, at, 1)),
  ArrowUp: (rows, at) => (at < 0 ? null : goTo(neighborChange(rows, at, -1))),
  Home: (rows) => goTo(neighborChange(rows, -1, 1)),
  End: (rows) => goTo(neighborChange(rows, rows.length, -1)),
  ArrowRight: arrowRight,
  ArrowLeft: arrowLeft,
  Enter: activate,
  ' ': activate,
};

/**
 * What a key does from the cursor row: ↑/↓ the previous and next change (the groups are skipped),
 * Home/End the first and last change, → opens a group (or enters it), ← closes it (or goes up to
 * it), Enter and Space go to a change or toggle a group. `null` when the key does nothing here. Pure.
 */
export function keyMove(
  rows: readonly ChangesRow[],
  cursor: string | null,
  key: string,
): KeyMove | null {
  const at = rows.findIndex((r) => r.key === cursor);
  return KEYS[key]?.(rows, at) ?? null;
}

/**
 * The row the cursor stands on in the drawn `rows`: itself, or the nearest group above it that is
 * drawn when a collapse hid it (`all` is the list with nothing collapsed). `null` stays `null`.
 */
export function visibleKey(
  all: readonly ChangesRow[],
  rows: readonly ChangesRow[],
  cursor: string | null,
): string | null {
  if (cursor === null || rows.some((r) => r.key === cursor)) return cursor;
  let at = all.findIndex((r) => r.key === cursor);
  for (let up = at < 0 ? undefined : parentOf(all, at); up; up = parentOf(all, at)) {
    if (rows.some((r) => r.key === up.key)) return up.key;
    at = all.indexOf(up);
  }
  return null;
}

/** The keys of the groups a change sits under in `rows` (built with nothing collapsed), to open them. */
export function groupsOf(rows: readonly ChangesRow[], changeId: string): string[] {
  const keys = new Set<string>();
  rows.forEach((row, at) => {
    if (!isChange(row) || row.changeId !== changeId) return;
    let from = at;
    for (let up = parentOf(rows, from); up; up = parentOf(rows, from)) {
      keys.add(up.key);
      from = rows.indexOf(up);
    }
  });
  return [...keys];
}
