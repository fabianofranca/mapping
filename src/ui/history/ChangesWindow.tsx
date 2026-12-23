import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isCommitView } from '../../app/historyView';
import { t } from '../../i18n';
import { locale } from '../../store/settings';
import {
  projectIndex,
  reviewEntries,
  type Change,
  type ReviewEntry,
  type ReviewTarget,
} from '../../model';
import { isMergeProposal } from '../review/mergeText';
import { reviewOrigin } from '../review/reviewOrigin';
import { isChangesReview } from '../review/useReviewCommands';
import type { MergeFilter, ReviewView } from '../../store/review';
import { selectItems } from '../../store/ui';
import { useEditor } from '../EditorContext';
import { IconButton, Segmented } from '../controls';
import { joinParts } from '../review/format';
import { Icon } from '../icons';
import { ChangeBadge } from '../review/ChangeBadge';
import { ChangeInline } from '../review/ChangeInline';
import { rowDomId } from '../review/levelRows';
import { LARGE_PROPOSAL, useVirtualWindow } from '../review/ReviewLevels';
import { ReviewShortcuts } from '../review/ReviewShortcuts';
import { StaleConflicts } from '../review/StaleConflicts';
import { useReviewNames, useReviewNavigate } from '../review/useReview';
import { useProjectHistory } from './useMergeInProgress';
import { scrollTopToShow } from '../review/virtualRows';
import { ToolWindow } from '../ToolWindow';
import {
  changesCountText,
  changesRows,
  comparedText,
  createdBadgeText,
  decisionStateText,
  groupsOf,
  keyMove,
  kindCounts,
  kindsText,
  mergeSideText,
  visibleKey,
  type ChangeRow,
  type ChangesRow,
  type DecisionState,
  type IncomingSection,
  type MergeSide,
  type MergeStates,
} from './changesRows';

// The Changes window (stage #4338, HC4, decisions 19 to 22): the left tool window of a History
// view. It lists the diff by page and container, each change on one line, and a row goes to its
// change. Read only: it never decides and writes nothing.
// It also serves a merge review of the live project (stage #5229, RV6, D13, D15, D37): the same rows
// with no page tree (stage #5731): the groups Conflicts and Coming in directly, each change once on two
// lines, with its place and a state badge (No side, Ours, Theirs, Mixed); deciding stays in the
// review's own controls. A restore review (stage #5731, decisions 39 to 41) keeps the page tree, with a
// decision badge on every row; a row that is not an item expands with Accept and Reject.

const NO_KEYS: ReadonlySet<string> = new Set();
type Names = NonNullable<ReturnType<typeof useReviewNames>>;

/** The review's selection as the ids of the changes it covers (a change, an item or a container). */
function useSelectedChanges(): ReadonlySet<string> {
  const { review } = useEditor();
  const selected = review.selected.value;
  const tree = review.derived.tree.value;
  return useMemo(() => {
    const whole = selected?.level === 'proposal' || selected?.level === 'project';
    if (!selected || !tree || whole) return NO_KEYS;
    return new Set(tree.changeIdsOf(selected));
  }, [selected, tree]);
}

/** In a restore an item row selects the item, decided in Details (decision 40); else the change. */
function targetOf(
  review: ReturnType<typeof useEditor>['review'],
  row: ChangeRow,
): ReviewTarget {
  const id = row.isItem ? row.itemId : undefined;
  const restore = reviewOrigin(review.derived.proposal.peek()) === 'restore';
  if (restore && id && review.derived.tree.peek()?.nodes.has(`item:${id}`)) {
    return { level: 'item', id };
  }
  return { level: 'change', id: row.changeId };
}

/**
 * Goes to a change row: a row on a deleted page shows Before first (the page exists there); the
 * next row on an existing page puts the view back (After in the commit view, else what it was
 * before the switch); a page change opens its page; then the review selects the change and the
 * canvas frames it.
 */
function useGoTo(): (row: ChangeRow) => void {
  const { review, session, open } = useEditor();
  const navigate = useReviewNavigate();
  const commitView = isCommitView(open.history);
  // The view this window replaced with Before for a deleted page, to give it back.
  const switched = useRef<ReviewView | null>(null);
  return (row) => {
    const view = review.view.value;
    if (row.deleted) {
      if (view !== 'before' && switched.current === null) switched.current = view;
      review.setView('before');
    } else if (switched.current !== null) {
      review.setView(switched.current);
      switched.current = null;
    } else if (commitView) review.setView('after');
    if (row.pageChange && row.pageId !== null) session.page.open(row.pageId);
    navigate(targetOf(review, row));
  };
}

/** Selects the item of an incoming marking row on the canvas (its page opens, the view centers); the review decides nothing. */
function useGoToIncoming(): (row: ChangeRow) => void {
  const { ui, session, store, canvas } = useEditor();
  return (row) => {
    const id = row.incoming?.markingId;
    const merged = store.committed.peek();
    if (!id || !merged || !row.isItem) return;
    const page = projectIndex(merged).pageOf.get(id);
    if (page !== undefined) session.page.open(page);
    const kind = row.incoming?.entity === 'arrow' ? 'arrow' : 'marking';
    selectItems(ui, [{ kind, id }]);
    canvas.current?.centerSelection();
  };
}

/** Only conflicts | All (D9). All reads `HEAD`: without History it is off and its tooltip says why (D15). */
function MergeFilterBar({ canAll }: { readonly canAll: boolean }) {
  const { review } = useEditor();
  return (
    <div class="changes-filter" data-merge-filter>
      <Segmented<MergeFilter>
        label={t('history.changes.filter.label')}
        value={review.mergeFilter.value}
        onSelect={(id) => review.setMergeFilter(id)}
        items={[
          { id: 'conflicts', label: t('history.changes.filter.conflicts') },
          {
            id: 'all',
            label: t('history.changes.filter.all'),
            disabled: !canAll,
            ...(canAll ? {} : { tooltip: t('history.changes.filter.noHistory') }),
          },
        ]}
      />
    </div>
  );
}

function Header({
  total,
  compared,
  kinds,
}: {
  readonly total: number;
  readonly compared: string | null;
  readonly kinds: string;
}) {
  return (
    <div class="changes-head" data-changes-head>
      <span class="changes-head-count" data-changes-count={total}>
        {changesCountText(total)}
      </span>
      {compared !== null && (
        <span class="changes-head-compared" title={compared}>
          {compared}
        </span>
      )}
      <span class="changes-head-kinds" title={kinds}>
        {kinds}
      </span>
    </div>
  );
}

/** The state of a row of a merge review: the side its conflicts took. Never a control. */
function SideBadge({ side }: { readonly side: MergeSide | undefined }) {
  if (side === undefined) return null;
  return (
    <span class="changes-row-side" data-merge-side={side}>
      {mergeSideText(side)}
    </span>
  );
}

/** The decision of a row of a restore review. Never a control. */
function StateBadge({ state }: { readonly state: DecisionState | undefined }) {
  if (state === undefined) return null;
  return (
    <span class="changes-row-state" data-decision={state}>
      {decisionStateText(state)}
    </span>
  );
}

/** The second line of a merge row (decision 44): where the change is, then the side it took. */
function PlaceLine({ row }: { readonly row: ChangeRow }) {
  if (row.place === undefined) return null;
  return (
    <span class="changes-row-line2">
      <span class="changes-row-place" title={row.place}>
        {row.place}
      </span>
      <SideBadge side={row.side} />
    </span>
  );
}

interface Position {
  readonly setsize: number;
  readonly posinset: number;
}

interface RowProps {
  readonly row: ChangesRow;
  readonly selected: boolean;
  readonly cursor: boolean;
  /** A change row is expanded inline (Before / After in the row). */
  readonly expanded?: boolean;
  readonly position: Position;
  readonly onToggle: (key: string) => void;
  readonly onPick: (row: ChangesRow) => void;
}

/** The attributes every row shares: the treeitem's role, level, position and state. */
function rowAttrs({ row, selected, cursor, position }: RowProps) {
  const group = row.kind !== 'change';
  const state = row.state === undefined ? undefined : decisionStateText(row.state);
  const label = joinParts(
    row.kind === 'change' ? [row.text, row.place, state] : [row.name, state],
  );
  const two = row.kind === 'change' && row.place !== undefined ? ' changes-row-two' : '';
  return {
    class: `changes-row changes-row-${row.kind}${two}${selected ? ' is-selected' : ''}${cursor ? ' is-cursor' : ''}`,
    id: rowDomId(row.key),
    role: 'treeitem' as const,
    'aria-level': row.depth + 1,
    'aria-setsize': position.setsize,
    'aria-posinset': position.posinset,
    'aria-expanded': group ? row.expanded : undefined,
    'aria-selected': selected,
    'aria-label': label,
    'data-row': row.key,
    style: { '--depth': row.depth },
  };
}

/** A page or container row: the chevron, the name, the tag of a deleted page and the count. */
function GroupRow(props: RowProps & { readonly row: Exclude<ChangesRow, ChangeRow> }) {
  const { row, onToggle, onPick } = props;
  return (
    <div
      {...rowAttrs(props)}
      data-changes-page={row.kind === 'page' ? (row.pageId ?? 'other') : undefined}
      data-changes-conflicts={row.kind === 'conflicts' ? '' : undefined}
      data-changes-incoming={row.kind === 'incoming' ? '' : undefined}
      onClick={() => onPick(row)}
    >
      <IconButton
        icon={row.expanded ? 'chevronDown' : 'chevronRight'}
        size="sm"
        tabIndex={-1}
        label={t(row.expanded ? 'tree.collapse' : 'tree.expand', { name: row.name })}
        // A mouse press leaves the focus on the tree (the keys stay with it).
        onMouseDown={(e: MouseEvent) => e.preventDefault()}
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          onToggle(row.key);
        }}
      />
      <span class="changes-row-label" title={row.name}>
        {row.name}
      </span>
      {row.kind === 'page' && row.deleted && (
        <span class="changes-row-tag">{t('history.changes.deleted')}</span>
      )}
      <SideBadge side={row.side} />
      <StateBadge state={row.state} />
      <span class="changes-row-count">{row.count}</span>
    </div>
  );
}

/** The click came from the row's open Before / After panel, which is part of the row (finding 1.2 of #5229, R132.3). */
const inPanel = (e: MouseEvent): boolean =>
  e.target instanceof Element && e.target.closest('[data-changes-panel]') !== null;

/** The key was pressed on a control of the panel. */
const isControlKey = (e: KeyboardEvent): boolean =>
  e.target instanceof Element && e.target.closest('[data-changes-panel] button') !== null;

/** The click came from a control of the panel. */
const onControl = (e: MouseEvent): boolean =>
  e.target instanceof Element && e.target.closest('button, input, textarea, a') !== null;

/** The badge of a created item says since when, in History. */
function createdLabel(
  row: ChangeRow,
  target: Parameters<typeof createdBadgeText>[0] | undefined,
): string | undefined {
  return row.entryKind === 'new' && target ? createdBadgeText(target) : undefined;
}

/**
 * An entry row (D2, D3): the text badge of its kind, one line of text with the full text as the tooltip
 * and a trailing chevron that says the row is clickable. A marking row selects the item; any other row
 * expands Before / After in place, and the chevron turns.
 */
function ChangeRowView(props: RowProps & { readonly row: ChangeRow }) {
  const { row, onPick, expanded } = props;
  const { open, review } = useEditor();
  const history = open.history;
  const changes = review.derived.proposal.value?.changes;
  const label = createdLabel(row, history?.target);
  const inline = useMemo(
    () =>
      expanded
        ? (row.incoming?.changes ?? changes ?? []).filter((c) =>
            row.changeIds.includes(c.id),
          )
        : [],
    [expanded, changes, row.changeIds, row.incoming],
  );
  return (
    <div
      {...rowAttrs(props)}
      class={`${rowAttrs(props).class}${expanded ? ' is-open' : ''}`}
      data-change={row.incoming ? undefined : row.changeId}
      data-incoming-change={row.incoming ? row.changeId : undefined}
      data-entry-kind={row.entryKind}
      data-open={expanded ? 'true' : undefined}
      onClick={(e) => {
        // In the open panel, a control (Accept, Reject) or text selected (a drag to copy a value) is
        // not a click on the row.
        if (inPanel(e) && (onControl(e) || window.getSelection()?.toString())) return;
        onPick(row);
      }}
    >
      <span class="changes-row-toggle" aria-hidden="true" />
      <ChangeBadge kind={row.entryKind} label={label} />
      <span class="changes-row-label" title={row.text}>
        {row.text}
      </span>
      {row.place === undefined && <SideBadge side={row.side} />}
      <StateBadge state={row.state} />
      <span class="row-chevron" aria-hidden="true">
        <Icon name="chevronRight" />
      </span>
      <PlaceLine row={row} />
      {expanded && (
        <div class="changes-row-inline" data-changes-panel>
          <ChangeInline
            changes={inline}
            readOnly={row.incoming !== undefined}
            names={row.incoming?.names}
          />
        </div>
      )}
    </div>
  );
}

function Row(props: RowProps) {
  const { row } = props;
  return row.kind === 'change' ? (
    <ChangeRowView {...props} row={row} />
  ) : (
    <GroupRow {...props} row={row} />
  );
}

/** Position among siblings of each row (`aria-posinset`, `aria-setsize`): rows of one parent and level. */
function positionsOf(rows: readonly ChangesRow[]): ReadonlyMap<string, Position> {
  const out = new Map<string, Position>();
  const open: { count: number; rows: string[] }[] = [];
  const close = (depth: number) => {
    while (open.length > depth) {
      const group = open.pop();
      group?.rows.forEach((key, i) =>
        out.set(key, { setsize: group.count, posinset: i + 1 }),
      );
    }
  };
  for (const row of rows) {
    close(row.depth + 1);
    while (open.length <= row.depth) open.push({ count: 0, rows: [] });
    const level = open[row.depth];
    if (!level) continue;
    level.count += 1;
    level.rows.push(row.key);
  }
  close(0);
  return out;
}

/** The collapsed groups: they belong to the proposal on show, another view starts expanded. */
function useCollapsed(proposalId: string) {
  const [state, set] = useState<{
    readonly id: string;
    readonly keys: ReadonlySet<string>;
  }>({ id: proposalId, keys: NO_KEYS });
  const collapsed = state.id === proposalId ? state.keys : NO_KEYS;
  const setKeys = (keys: ReadonlySet<string>) => set({ id: proposalId, keys });
  const toggle = (key: string, open?: boolean) => {
    const next = new Set(collapsed);
    if (open === undefined ? !next.has(key) : !open) next.add(key);
    else next.delete(key);
    setKeys(next);
  };
  return { collapsed, setKeys, toggle };
}

/** The rows with nothing collapsed (to find a change's groups) and as drawn, with their positions. */
function useChangeRows(
  fresh: Names,
  collapsed: ReadonlySet<string>,
  incoming: IncomingSection | null,
) {
  const { review } = useEditor();
  const d = review.derived;
  // `useReviewNames` builds a new object on every render: the rows follow its three parts.
  const names = useMemo(
    (): Names => fresh,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fresh.current, fresh.preview, fresh.proposal],
  );
  const pages = d.changePages.value;
  const proposed = d.fullPreview.value;
  const types = d.changeTypes.value;
  // A merge review: the conflicts and the decisions give each row its side badge; a restore
  // review: the decisions give every row of the tree its badge.
  const decisions = names.proposal.decisions;
  // Every change of a merge proposal waits for a side, also one that is no live conflict (a creation of what
  // ours removed): the rows count them all, as the Details header does.
  const merge = useMemo(
    (): MergeStates | undefined =>
      isMergeProposal(names.proposal)
        ? { conflictIds: new Set(names.proposal.changes.map((c) => c.id)), decisions }
        : undefined,
    [names.proposal, decisions],
  );
  const restore = reviewOrigin(names.proposal) === 'restore' ? decisions : undefined;
  // The rows hold translated text, so a language change rebuilds them.
  const lang = locale.value;
  const all = useMemo(
    () =>
      changesRows({
        names,
        pages,
        proposed,
        types,
        collapsed: NO_KEYS,
        merge,
        restore,
        ...(incoming ? { incoming } : {}),
      }),
    // `lang`: what `t()` returns inside `changesRows`, which the rule does not see.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [names, pages, proposed, types, merge, restore, incoming, lang],
  );
  const rows = useMemo(
    () =>
      collapsed.size === 0
        ? all
        : changesRows({
            names,
            pages,
            proposed,
            types,
            collapsed,
            merge,
            restore,
            ...(incoming ? { incoming } : {}),
          }),
    // `lang`: what `t()` returns inside `changesRows`, which the rule does not see.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, names, pages, proposed, types, collapsed, merge, restore, incoming, lang],
  );
  const positions = useMemo(() => positionsOf(rows), [rows]);
  return { all, rows, positions };
}

/**
 * The keyboard's row: the selected change's, until a key or a click moves it. A change selected
 * elsewhere (the canvas, Details) opens its groups and the cursor follows it.
 */
function useCursor(
  all: readonly ChangesRow[],
  collapsed: ReadonlySet<string>,
  setKeys: (keys: ReadonlySet<string>) => void,
) {
  const { review } = useEditor();
  const [cursor, setCursor] = useState<string | null>(null);
  const selected = review.selected.value;
  const wanted = selected?.level === 'change' ? selected.id : null;
  // Groups open only when the selection changes: a collapse the person made stays collapsed.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (wanted === null) {
      opened.current = null;
      return;
    }
    const moved = opened.current !== wanted;
    if (moved) {
      opened.current = wanted;
      const closed = groupsOf(all, wanted).filter((k) => collapsed.has(k));
      if (closed.length > 0)
        setKeys(new Set([...collapsed].filter((k) => !closed.includes(k))));
    }
    setCursor((now) => {
      const here = all.find((r) => r.key === now);
      // A key or a click moved the cursor on its own: a rebuilt list leaves it where it is.
      if (!moved && here) return now;
      if (here?.kind === 'change' && here.changeId === wanted) return now;
      return all.find((r) => r.kind === 'change' && r.changeId === wanted)?.key ?? now;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, all]);
  return { cursor, setCursor };
}

function ChangesList({
  names,
  incoming,
}: {
  readonly names: Names;
  readonly incoming: IncomingSection | null;
}) {
  const goTo = useGoTo();
  const goToIncoming = useGoToIncoming();
  const selectedChanges = useSelectedChanges();
  const scroller = useRef<HTMLDivElement>(null);
  const { collapsed, setKeys, toggle } = useCollapsed(names.proposal.id);
  const { all, rows, positions } = useChangeRows(names, collapsed, incoming);
  const { cursor: picked, setCursor } = useCursor(all, collapsed, setKeys);
  // A cursor row hidden by a collapse stands on the closed group that hides it.
  const cursor = visibleKey(all, rows, picked);

  const keys = useMemo(() => rows.map((r) => r.key), [rows]);
  // The two-line rows of a merge review are measured apart from the group headers.
  const tall = useMemo(
    () =>
      new Set(
        rows.flatMap((r) =>
          r.kind === 'change' && r.place !== undefined ? [r.key] : [],
        ),
      ),
    [rows],
  );
  const large = rows.length > LARGE_PROPOSAL;
  const win = useVirtualWindow(keys, tall, scroller);
  const start = large ? win.start : 0;
  const end = large ? win.end : rows.length;
  const cursorAt = cursor === null ? -1 : keys.indexOf(cursor);

  // Scrolls to the cursor row when it moves (a key, the canvas) and keeps it drawn.
  useEffect(() => {
    const el = scroller.current;
    if (!el || cursorAt < 0 || !win.measured) return;
    el.scrollTop = scrollTopToShow(win.offsets, cursorAt, el.scrollTop, el.clientHeight);
    win.measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor, win.measured]);

  const [inline, setInline] = useState<ReadonlySet<string>>(NO_KEYS);
  const toggleInline = (key: string) => {
    const next = new Set(inline);
    if (!next.delete(key)) next.add(key);
    setInline(next);
  };
  // A marking (or a page) row selects it; any other row opens Before / After in place (D2).
  const goRow = (row: ChangeRow) => (row.incoming ? goToIncoming(row) : goTo(row));
  // A restore decides what is not an item, a page included, in its own row (decision 40).
  const restore = reviewOrigin(names.proposal) === 'restore';
  const activate = (row: ChangeRow) => {
    goRow(row);
    if (!row.isItem && (restore || !row.pageChange)) toggleInline(row.key);
  };
  const pick = (row: ChangesRow) => {
    setCursor(row.key);
    scroller.current?.focus({ preventScroll: true });
    if (row.kind === 'change') activate(row);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The keys of a control in an open panel are its own (Enter and Space press it).
    if (e.altKey || e.ctrlKey || e.metaKey || isControlKey(e)) return;
    const move = keyMove(rows, cursor, e.key);
    if (!move) return;
    e.preventDefault();
    if (move.kind === 'toggle') {
      toggle(move.key, move.open);
      return;
    }
    moveTo(move.key, e.key);
  };
  // The arrows only move and select; Enter and Space also open a row that is not a marking.
  const moveTo = (rowKey: string, pressed: string) => {
    setCursor(rowKey);
    const row = rows.find((r) => r.key === rowKey);
    if (row?.kind !== 'change') return;
    if (pressed === 'Enter' || pressed === ' ') activate(row);
    else goRow(row);
  };
  const described = cursor !== null && cursorAt >= start && cursorAt < end;

  return (
    <div
      ref={scroller}
      class="changes-list"
      role="tree"
      aria-label={t('history.changes.list')}
      tabIndex={0}
      aria-activedescendant={described ? rowDomId(cursor) : undefined}
      onKeyDown={onKeyDown}
    >
      <div style={{ height: `${large ? win.before : 0}px` }} aria-hidden="true" />
      {rows.slice(start, end).map((row) => (
        <Row
          key={row.key}
          row={row}
          selected={row.kind === 'change' && selectedChanges.has(row.changeId)}
          cursor={row.key === cursor}
          expanded={inline.has(row.key)}
          position={positions.get(row.key) ?? { setsize: 1, posinset: 1 }}
          onToggle={toggle}
          onPick={pick}
        />
      ))}
      <div style={{ height: `${large ? win.after : 0}px` }} aria-hidden="true" />
    </div>
  );
}

/** The entries the header counts: the review's own and, on All, what comes in directly. */
function useHeaderEntries(
  names: Names | null,
  incoming: IncomingSection | null,
): readonly ReviewEntry[] {
  return useMemo(
    () => [
      ...(names ? reviewEntries(names.proposal) : []),
      ...(incoming
        ? reviewEntries({ changes: incoming.changes as readonly Change[] })
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `names` follows `names.proposal`
    [names?.proposal, incoming],
  );
}

/** The empty list's words: a merge on Only conflicts with none says so and points to All. */
function emptyText(merge: boolean, onlyConflicts: boolean): string {
  return t(
    merge && onlyConflicts ? 'history.changes.noConflicts' : 'history.changes.empty',
  );
}

/** The "new conflicts" notice of a merge review (decision 45): its button goes to the first of them. */
function StaleChanges({ root }: { readonly root: { current: HTMLElement | null } }) {
  const { review } = useEditor();
  const navigate = useReviewNavigate();
  return (
    <StaleConflicts
      onShow={() => {
        const [first] = review.staleNotice.value;
        if (first !== undefined) navigate({ level: 'change', id: first });
      }}
      // The X goes away with the notice: focus goes to the list, never to the body.
      onDismiss={() => {
        review.dismissStaleNotice();
        root.current?.querySelector<HTMLElement>('[role="tree"]')?.focus();
      }}
    />
  );
}

function ChangesContent({
  names,
  incoming,
}: {
  readonly names: Names;
  readonly incoming: IncomingSection | null;
}) {
  const merge = isMergeProposal(names.proposal);
  const reviewing = isChangesReview(names.proposal);
  const { open, review } = useEditor();
  const projectHistory = useProjectHistory();
  const history = open.history;
  const root = useRef<HTMLDivElement>(null);
  // The header counts entries (D21), not changes: a marking and its annotations are one.
  const entries = useHeaderEntries(names, incoming);
  return (
    <div class="changes-window" ref={root}>
      {reviewing && <StaleChanges root={root} />}
      {merge && <MergeFilterBar canAll={projectHistory !== null} />}
      <Header
        total={entries.length}
        compared={history ? comparedText(history.target) : null}
        kinds={kindsText(kindCounts(entries))}
      />
      {entries.length === 0 ? (
        <p class="muted changes-empty">
          {emptyText(merge, review.mergeFilter.value === 'conflicts')}
        </p>
      ) : (
        <ChangesList names={names} incoming={incoming} />
      )}
      {reviewing && <ReviewShortcuts />}
    </div>
  );
}

function ChangesBody() {
  const { open, review } = useEditor();
  const names = useReviewNames();
  // On All, what the incoming reader last compared (D9); it keeps it while it reads again.
  const incoming = review.mergeFilter.value === 'all' ? review.incoming.value : null;
  const history = open.history;
  // A commit whose parent cannot be read is a plain snapshot: no diff, and the window says so.
  if (history?.proposalId === null) {
    return <p class="muted changes-empty">{t('history.changes.noParent')}</p>;
  }
  if (!names || (!history && !isChangesReview(names.proposal))) return null;
  return <ChangesContent names={names} incoming={incoming} />;
}

/**
 * The left window of a History view or of a merge or restore review of the live project. The open project's own
 * editor, behind a History view, draws nothing.
 */
export function ChangesWindow() {
  const { open, review } = useEditor();
  if (!open.history && !isChangesReview(review.derived.proposal.value)) return null;
  return (
    <ToolWindow id="changes">
      <ChangesBody />
    </ToolWindow>
  );
}
