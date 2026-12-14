import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { BREAKPOINTS } from '../../theme/breakpoints';
import {
  CANVAS_FILTER,
  CHANGE_TYPES,
  effectiveFilters,
  hasActiveFilters,
  reviewKey,
  type Change,
  type ChangeType,
  type ReviewFilters as ReviewFiltersState,
  type LevelSummary,
  type Proposal,
  type ReviewTarget,
} from '../../model';
import { useEditor } from '../EditorContext';
import { Icon } from '../icons';
import { Popover } from '../Popover';
import { Notice } from '../Notice';
import { useMediaQuery } from '../useMediaQuery';
import { Button, Chip, Choice, IconButton, Segmented, Select } from '../controls';
import { ChangeKind, changeKindLabel } from './ChangeKind';
import {
  changePageName,
  changePerspectiveName,
  changeSummary,
  changeTitle,
  targetName,
  tellsPages,
  type ReviewNames,
} from './changeText';
import { REVIEW_KEYS, type DecisionValue } from './DecisionControl';
import { Flag } from './Flag';
import { useReviewTitle } from './HeaderKind';
import { LevelCounts } from './ProposalRow';
import { changeBadge, levelBadge } from './RevisedFlag';
import { ReviewRow } from './ReviewRow';
import {
  allNodeKeys,
  ancestorKeys,
  buildLevelRows,
  initiallyCollapsed,
  levelParents,
  rowDomId,
  rowPositions,
  type LevelRow,
} from './levelRows';
import { useDecidable, useDecide, useReviewNames, useReviewNavigate } from './useReview';
import { useReviewCommands } from './useReviewCommands';
import {
  drawnRange,
  rowOffsets,
  scrollTopToShow,
  visibleRows,
  type RowSizes,
} from './virtualRows';

// Proposals window in review mode (HANDOFF-PROPOSALS 5.2 and 5.4): filters (type, image,
// layer, decision, conflicts only), the Project → Image → Item → Change levels with the
// three-state decision on each one, and the shortcuts footer. The list is virtualized
// (thousands of changes): only the rows in view are drawn. A large proposal starts
// with the images collapsed, except the selected one.

/** Above this the proposal starts with the groups collapsed (HANDOFF-PROPOSALS 5.4). */
export const LARGE_PROPOSAL = 150;
/** Rows drawn beyond the visible ones, so scrolling does not flicker. */
const OVERSCAN = 12;
/** Without a measurement (first frame, tests), how many rows to draw. */
const UNMEASURED_ROWS = 80;

function decisionOf(p: Proposal, changeId: string): DecisionValue {
  return p.decisions[changeId]?.state ?? null;
}

function levelValue(summary: LevelSummary | undefined): DecisionValue {
  if (summary?.state === 'accepted') return 'accepted';
  if (summary?.state === 'rejected') return 'rejected';
  return null;
}

/** The virtual window: the rows to draw and the space the rows left out take above and below. */
interface VirtualWindow {
  readonly start: number;
  readonly end: number;
  /** Height of the rows before `start` and after `end`. */
  readonly before: number;
  readonly after: number;
  /** Where each row starts (`offsets[count]` is the height of the list). */
  readonly offsets: readonly number[];
  /** `false` until the first measurement (first frame, tests). */
  readonly measured: boolean;
  readonly measure: () => void;
}

/** What the virtual window has learned about the rows (kept between renders, outside the state). */
interface KnownRows {
  readonly heights: Map<string, number>;
  tallGuess: number;
  /** Width of the list when `heights` were read: a new width rewraps the tall rows. */
  width: number;
  base: number;
  keys: readonly string[];
  tall: ReadonlySet<string>;
}

interface WindowView {
  readonly first: number;
  readonly last: number;
  readonly height: number;
  readonly base: number;
  /** Bumped when a measured height changes, so the offsets are computed again. */
  readonly version: number;
}

const sizesOf = (k: KnownRows, base: number): RowSizes => ({
  base,
  measured: k.heights,
  tall: k.tall,
  tallGuess: k.tallGuess || base * 2,
});

/** Forgets the measured heights when the width or the ordinary row height changed; says if it did. */
function forgetStale(el: HTMLElement, k: KnownRows, base: number): boolean {
  if (el.clientWidth === k.width && (base <= 0 || base === k.base)) return false;
  k.width = el.clientWidth;
  if (base > 0) k.base = base;
  k.heights.clear();
  k.tallGuess = 0;
  return true;
}

/** Remembers the height of a drawn row; says if it differs from what was known. */
function rememberHeight(k: KnownRows, node: HTMLElement): boolean {
  const key = node.dataset.row ?? '';
  const height = node.offsetHeight;
  if (height <= 0 || k.heights.get(key) === height) return false;
  k.heights.set(key, height);
  if (k.tall.has(key)) k.tallGuess = Math.max(k.tallGuess, height);
  return true;
}

/**
 * Reads the heights of the rows drawn. The base height comes from an ordinary item row: the group
 * header (replaced proposal) and the rows that tell a perspective have another height.
 */
function readDrawnRows(
  el: HTMLElement,
  k: KnownRows,
): { readonly base: number; readonly changed: boolean } {
  const drawn = [...el.querySelectorAll<HTMLElement>('[data-row]')];
  const ordinary = drawn.find(
    (n) => !n.hasAttribute('data-group') && !k.tall.has(n.dataset.row ?? ''),
  );
  const base = ordinary?.offsetHeight ?? 0;
  let changed = forgetStale(el, k, base);
  for (const node of drawn) changed = rememberHeight(k, node) || changed;
  return { base, changed };
}

const sameView = (v: WindowView, w: Omit<WindowView, 'version'>): boolean =>
  v.first === w.first && v.last === w.last && v.height === w.height && v.base === w.base;

/** The next view: the same object while nothing the render uses changed (scrolling inside the same rows). */
function nextView(
  v: WindowView,
  seen: { readonly first: number; readonly last: number },
  height: number,
  base: number,
  changed: boolean,
): WindowView {
  const next = { ...seen, height, base };
  if (!changed && sameView(v, next)) return v;
  return { ...next, version: v.version + (changed ? 1 : 0) };
}

/**
 * Window of the rows in view inside the scrolling container. Rows have different heights (the ones
 * that tell a perspective wrap to two lines), so each drawn row is measured and the others take
 * the height of their kind until they are drawn. Keeps only the first and last visible row:
 * scrolling within the same rows does not render again.
 */
export function useVirtualWindow(
  keys: readonly string[],
  tall: ReadonlySet<string>,
  scroller: { current: HTMLElement | null },
): VirtualWindow {
  const [view, setView] = useState<WindowView>({
    first: 0,
    last: 0,
    height: 0,
    base: 0,
    version: 0,
  });
  const measureRef = useRef(() => {});
  const known = useRef<KnownRows>({
    heights: new Map(),
    tallGuess: 0,
    width: 0,
    base: 0,
    keys,
    tall,
  });
  known.current.keys = keys;
  known.current.tall = tall;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      const k = known.current;
      const { base, changed } = readDrawnRows(el, k);
      const offsets = rowOffsets(k.keys, sizesOf(k, base));
      const seen =
        base > 0
          ? visibleRows(offsets, el.scrollTop, el.clientHeight)
          : { first: 0, last: 0 };
      setView((v) => nextView(v, seen, el.clientHeight, base, changed));
    };
    measureRef.current = measure;
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [scroller]);
  const measure = () => measureRef.current();
  const count = keys.length;
  const offsets = rowOffsets(keys, sizesOf(known.current, view.base));
  const measured = view.base > 0 && view.height > 0;
  const { start, end } = measured
    ? drawnRange(count, view, OVERSCAN)
    : { start: 0, end: Math.min(count, UNMEASURED_ROWS) };
  // New rows drawn (or the first time with rows): measures them again.
  const firstKey = keys[start];
  const lastKey = keys[end - 1];
  useLayoutEffect(() => measureRef.current(), [count, start, end, firstKey, lastKey]);
  return {
    start,
    end,
    before: measured ? (offsets[start] ?? 0) : 0,
    after: measured ? (offsets[count] ?? 0) - (offsets[end] ?? 0) : 0,
    offsets,
    measured,
    measure,
  };
}

/**
 * How many filter groups are active (decision, types, image, layer, conflicts only,
 * revised only, open perspective only):
 * counts groups, not values.
 */
export function activeFilterGroups(f: ReviewFiltersState): number {
  return activeFilterConditions(f).filter(Boolean).length;
}

/**
 * One condition per filter group (decision, types, image, layer, conflicts only,
 * reviewed only, open perspective only): `true` when the group is active. `hasActiveFilters`
 * (`src/model/proposalView.ts`) has the same list; the `activeFilterGroups` test checks
 * the two.
 */
export function activeFilterConditions(f: ReviewFiltersState): readonly boolean[] {
  return [
    f.decision !== 'all',
    f.types.length > 0,
    f.imageId !== null,
    f.layerId !== null,
    f.onlyConflicts,
    f.onlyRevised,
    f.onlyPerspective,
  ];
}

/**
 * Review filters, collapsed into one row: the **Filters** button (with the count of active
 * groups) opens a popover with the controls. Choosing a filter does not close the popover.
 */
export function ReviewFilters({ names }: { readonly names: ReviewNames }) {
  const { review, session } = useEditor();
  const decidable = useDecidable();
  // The checkbox only exists with a perspective open.
  const openPerspective = session.perspective.id.value;
  const perspectiveName =
    session.perspective.perspectives.value.find((x) => x.id === openPerspective)?.name ??
    t('perspective.principal');
  const d = review.derived;
  // With the Main one open the perspective filter restricts nothing: it is off and out of the count.
  const filters = effectiveFilters(review.filters.value, openPerspective);
  const counts = d.counts.value;
  const tree = d.tree.value;
  const active = hasActiveFilters(filters);
  const groups = activeFilterGroups(filters);
  const shown = d.visibleIds.value.length;
  const images = (tree?.root.children ?? []).filter((n) => n.level === 'image');
  const hasCanvas = (tree?.changeIdsOf({ level: 'canvas', id: null }).length ?? 0) > 0;
  const layers = names.preview?.layers ?? names.current.layers;
  const toggleType = (type: ChangeType) => {
    const set = new Set(filters.types);
    if (set.has(type)) set.delete(type);
    else set.add(type);
    review.setFilters({ types: CHANGE_TYPES.filter((x) => set.has(x)) });
  };
  return (
    <div class="review-filters">
      <Popover
        panelClass="review-filters-panel"
        label={t('review.filters')}
        trigger={({ open, toggle }) => (
          <Button size="sm" aria-haspopup="dialog" aria-expanded={open} onClick={toggle}>
            <Icon name="filter" />
            {groups > 0
              ? t('review.filtersButtonCount', { count: groups })
              : t('review.filtersButton')}
          </Button>
        )}
      >
        {decidable && (
          <Segmented
            label={t('review.filter.decision')}
            value={filters.decision}
            onSelect={(decision) => review.setFilters({ decision })}
            items={[
              { id: 'all', label: t('review.filter.all', { count: counts.total }) },
              {
                id: 'undecided',
                label: t('review.filter.undecided', { count: counts.undecided }),
              },
              {
                id: 'accepted',
                label: t('review.filter.accepted', { count: counts.accepted }),
              },
              {
                id: 'rejected',
                label: t('review.filter.rejected', { count: counts.rejected }),
              },
            ]}
          />
        )}
        <span class="review-chips" role="group" aria-label={t('review.filter.type')}>
          {CHANGE_TYPES.map((type) => (
            <Chip
              key={type}
              pressed={filters.types.includes(type)}
              onClick={() => toggleType(type)}
            >
              <ChangeKind type={type} size="sm" decorative />
              {changeKindLabel(type)}
            </Chip>
          ))}
        </span>
        <span class="review-select">
          <Select
            size="sm"
            aria-label={t('review.filter.image')}
            value={filters.imageId ?? ''}
            onChange={(e) =>
              review.setFilters({ imageId: e.currentTarget.value || null })
            }
          >
            <option value="">{t('review.filter.allImages')}</option>
            {hasCanvas && (
              <option value={CANVAS_FILTER}>{t('review.filter.canvas')}</option>
            )}
            {images.map((n) => (
              <option key={n.id} value={n.id ?? ''}>
                {targetName(names, { level: 'image', id: n.id })}
              </option>
            ))}
          </Select>
        </span>
        <span class="review-select">
          <Select
            size="sm"
            aria-label={t('review.filter.layer')}
            value={filters.layerId ?? ''}
            onChange={(e) =>
              review.setFilters({ layerId: e.currentTarget.value || null })
            }
          >
            <option value="">{t('review.filter.allLayers')}</option>
            {layers.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </span>
        <Choice
          checked={filters.onlyConflicts}
          label={t('review.filter.onlyConflicts', { count: counts.conflicts })}
          onChange={(e) => review.setFilters({ onlyConflicts: e.currentTarget.checked })}
        />
        {(counts.revised > 0 || filters.onlyRevised) && (
          <Choice
            checked={filters.onlyRevised}
            label={t('review.filter.onlyRevised', { count: counts.revised })}
            onChange={(e) => review.setFilters({ onlyRevised: e.currentTarget.checked })}
          />
        )}
        {openPerspective !== null && (
          <Choice
            checked={filters.onlyPerspective}
            label={t('review.filter.onlyPerspective', { name: perspectiveName })}
            onChange={(e) =>
              review.setFilters({ onlyPerspective: e.currentTarget.checked })
            }
          />
        )}
      </Popover>
      {active && (
        <>
          <span class="muted review-shown">
            {t('review.filter.shown', { shown, total: counts.total })}
          </span>
          <Button size="sm" variant="ghost" onClick={() => review.clearFilters()}>
            {t('review.filter.clear')}
          </Button>
        </>
      )}
    </div>
  );
}

/**
 * Footer with the main shortcuts (desktop). In a narrow window (same threshold as
 * `ReviewBar`) it shows only the first three, on one line; the others still work by
 * keyboard and in Help › Shortcuts.
 */
function ShortcutFooter() {
  const { review } = useEditor();
  const decidable = useDecidable();
  const compact = useMediaQuery(`(max-width: ${BREAKPOINTS.compact}px)`);
  // A history session decides and applies nothing: only the navigation keys are offered.
  const all: readonly [string, string][] = decidable
    ? [
        [REVIEW_KEYS.accept, t('review.accept')],
        [REVIEW_KEYS.reject, t('review.reject')],
        [REVIEW_KEYS.nextPending, t('review.nextPending')],
        [REVIEW_KEYS.nextConflict, t('review.nextConflict')],
        [REVIEW_KEYS.toggleView, t('review.view.toggle')],
        [
          REVIEW_KEYS.apply,
          t(
            review.derived.canConclude.value
              ? 'review.concludeShort'
              : 'review.applyShort',
          ),
        ],
      ]
    : [
        [REVIEW_KEYS.nextConflict, t('review.nextConflict')],
        [REVIEW_KEYS.toggleView, t('review.view.toggle')],
      ];
  const items = compact ? all.slice(0, 3) : all;
  return (
    <div
      class={compact ? 'review-footer review-footer-compact' : 'review-footer'}
      role="group"
      aria-label={t('review.shortcuts')}
    >
      {items.map(([key, label]) => (
        <span key={key}>
          <kbd class="kbd">{key}</kbd>
          {label}
        </span>
      ))}
    </div>
  );
}

/** Rows of a replaced proposal: "No decision / Accepted, not applied / Rejected". */
type SupersededRow =
  | {
      readonly kind: 'group';
      readonly key: string;
      readonly label: string;
      readonly count: number;
    }
  | { readonly kind: 'change'; readonly key: string; readonly id: string };

function supersededRows(review: ReturnType<typeof useEditor>['review']): SupersededRow[] {
  const s = review.derived.supersession.value;
  if (!s) return [];
  const visible = new Set(review.derived.visibleIds.value);
  const out: SupersededRow[] = [];
  const groups: [string, readonly string[]][] = [
    [t('review.superseded.undecided'), s.leftBehind.undecided],
    [t('review.superseded.acceptedPending'), s.leftBehind.acceptedPending],
    [t('review.superseded.rejected'), s.leftBehind.rejected],
  ];
  for (const [label, ids] of groups) {
    const shown = ids.filter((id) => visible.has(id));
    if (shown.length === 0) continue;
    out.push({ kind: 'group', key: `group:${label}`, label, count: shown.length });
    for (const id of shown) out.push({ kind: 'change', key: `change:${id}`, id });
  }
  return out;
}

export function ReviewLevels() {
  const { review, canvas, session } = useEditor();
  const names = useReviewNames();
  const d = review.derived;
  const p = d.proposal.value;
  const proposalTitle = useReviewTitle(p);
  const tree = d.tree.value;
  const decide = useDecide();
  const decidable = useDecidable();
  const navigate = useReviewNavigate();
  const scroller = useRef<HTMLDivElement>(null);
  // A mouse press on a row button leaves the focus on the tree (#2160).
  const focusTree = () => scroller.current?.focus({ preventScroll: true });

  // Collapsed nodes: state of this window, new for each proposal.
  const [collapsedState, setCollapsed] = useState<{
    readonly id: string | null;
    readonly keys: ReadonlySet<string>;
  }>({ id: null, keys: new Set() });
  const proposalId = p?.id ?? null;
  const large = (p?.changes.length ?? 0) > LARGE_PROPOSAL;
  const collapsed = useMemo(
    (): ReadonlySet<string> =>
      collapsedState.id === proposalId
        ? collapsedState.keys
        : tree && large
          ? initiallyCollapsed(tree)
          : new Set<string>(),
    [collapsedState, proposalId, tree, large],
  );
  const setKeys = (keys: ReadonlySet<string>) =>
    setCollapsed({ id: p?.id ?? null, keys });

  const parents = useMemo(
    () => (tree ? levelParents(tree) : new Map<string, string>()),
    [tree],
  );
  const selected = review.selected.value;
  const selectedKey = selected ? reviewKey(selected) : null;

  // A selection that changes (N, C, canvas, Details) opens the collapsed groups down to it.
  useEffect(() => {
    if (!selectedKey) return;
    const closed = ancestorKeys(parents, selectedKey).filter((k) => collapsed.has(k));
    if (closed.length === 0) return;
    const next = new Set(collapsed);
    for (const k of closed) next.delete(k);
    setKeys(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, parents]);

  const filters = effectiveFilters(review.filters.value, session.perspective.id.value);
  const visibleIds = d.visibleIds.value;
  const active = hasActiveFilters(filters);
  const superseded = p?.status === 'superseded';
  const rows: readonly LevelRow[] = useMemo(
    () =>
      tree && !superseded
        ? buildLevelRows(tree, {
            visible: active ? new Set(visibleIds) : null,
            collapsed,
          })
        : [],
    [tree, superseded, active, visibleIds, collapsed],
  );
  const flat = superseded ? supersededRows(review) : null;
  const count = flat ? flat.length : rows.length;
  const rowKeys = flat ? flat.map((r) => r.key) : rows.map((r) => r.key);
  // The rows that tell their perspective are taller (two lines): the window needs to know them
  // before they are drawn.
  const tall = useMemo(
    () =>
      new Set(
        names && p
          ? p.changes
              .filter((c) => changePerspectiveName(names, c) !== null)
              .map((c) => `change:${c.id}`)
          : [],
      ),
    [names, p],
  );
  const win = useVirtualWindow(rowKeys, tall, scroller);

  // Scrolls to the selected row when it changes (keyboard, N, canvas) and when the row's
  // measurement arrives after the first render. Scrolls once per selection: expanding or
  // collapsing a group afterwards does not make the list jump back.
  const measured = win.measured;
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !selectedKey) {
      scrolledTo.current = null;
      return;
    }
    const scope = `${proposalId}|${selectedKey}`;
    if (scrolledTo.current === scope) return;
    const index = flat
      ? flat.findIndex((r) => r.key === selectedKey)
      : rows.findIndex((r) => r.key === selectedKey);
    if (index < 0 || !measured) return;
    scrolledTo.current = scope;
    el.scrollTop = scrollTopToShow(win.offsets, index, el.scrollTop, el.clientHeight);
    // The window follows right away: the selected row stays drawn (target of the activedescendant).
    win.measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, proposalId, count, measured]);

  const positions = useMemo(
    () =>
      rowPositions(
        flat ? flat.filter((r) => r.kind === 'change') : rows,
        flat ? new Map<string, string>() : parents,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, parents, superseded],
  );
  const selectedIndex = selectedKey
    ? flat
      ? flat.findIndex((r) => r.key === selectedKey)
      : rows.findIndex((r) => r.key === selectedKey)
    : -1;

  if (!p || !tree || !names) return null;

  const levels = d.levels.value;
  const types = d.changeTypes.value;
  const levelTypes = d.levelTypes.value;
  const situation = d.situation.value;
  const conflicts = d.conflictIds.value;
  const revisedIds = d.revisedIds.value;
  const invalid = d.invalid.value;
  const notes = d.notes.value;
  const fresh = review.newConflicts.value;
  const staleFresh = review.staleNotice.value;
  const undo = review.undoable.value;
  const together = new Set(undo?.cascaded ?? []);
  const comparison = d.supersession.value?.comparison ?? null;
  const open = p.status === 'open';
  const changesById = new Map(p.changes.map((c) => [c.id, c]));
  const showPages = tellsPages(names);
  const closedReason = open ? undefined : t('review.closedReason');

  const toggle = (key: string) => {
    const next = new Set(collapsed);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setKeys(next);
  };

  const changeRow = (c: Change, key: string, depth: number) => {
    const target: ReviewTarget = { level: 'change', id: c.id };
    const decision = decisionOf(p, c.id);
    const state = decision ?? 'undecided';
    const s = situation.get(c.id);
    const conflict = conflicts.has(c.id);
    const applied = Object.hasOwn(p.applied, c.id);
    const compare = comparison?.get(c.id);
    const label = changeTitle(names, c);
    const summaryText = changeSummary(names, c);
    return (
      <ReviewRow
        key={key}
        rowKey={key}
        depth={depth}
        label={label}
        page={showPages ? changePageName(names, c) : null}
        perspective={changePerspectiveName(names, c)}
        state={state}
        type={types.get(c.id) ?? null}
        expandable={false}
        expanded={false}
        selected={selectedKey === key}
        position={positions.get(key)}
        invalid={invalid.changeIds.has(c.id)}
        revised={changeBadge(p, revisedIds, c.id)}
        conflict={conflict}
        decision={decision}
        decisionDisabled={!open || applied}
        disabledReason={applied ? t('review.appliedReason') : closedReason}
        summary={
          <span class="review-row-text" title={summaryText}>
            {summaryText}
          </span>
        }
        flags={
          <>
            {s?.locked && (
              <span class="review-row-icon" title={t('review.lockedItem')}>
                <Icon name="lock" />
              </span>
            )}
            {conflict && (
              <Flag tone="warn" icon="warning">
                {fresh.has(c.id)
                  ? t('review.flag.newConflict')
                  : t('review.flag.conflict')}
              </Flag>
            )}
            {invalid.changeIds.has(c.id) && (
              <Flag tone="danger">{t('review.flag.involved')}</Flag>
            )}
            {together.has(c.id) && (
              <Flag icon="link" title={t('review.flag.togetherHint')}>
                {t('review.flag.together')}
              </Flag>
            )}
            {applied && <Flag tone="ok">{t('review.flag.applied')}</Flag>}
            {compare && (
              <Flag tone={compare === 'missing' ? 'danger' : 'neutral'}>
                {t(`review.compare.${compare}`)}
              </Flag>
            )}
            {notes.has(key) && (
              <span class="review-row-icon" title={t('review.hasNote')}>
                <Icon name="note" />
              </span>
            )}
          </>
        }
        onSelect={() => {
          // Click on the change: focus goes to its marker in Details (the arrows only scroll).
          navigate(target);
          review.requestMark(c.id);
        }}
        onToggle={() => {}}
        onPointerFocus={focusTree}
        onDecide={(state) => decide(target, state)}
      />
    );
  };

  const nodeRow = (row: LevelRow) => {
    const summary = levels.get(row.key);
    const ids = tree.changeIdsOf(row.target);
    const hasConflict = ids.some((id) => conflicts.has(id));
    const hasLock = ids.some((id) => situation.get(id)?.locked === true);
    const label =
      row.target.level === 'proposal' ? proposalTitle : targetName(names, row.target);
    const isInvalid = ids.some((id) => invalid.changeIds.has(id));
    return (
      <ReviewRow
        key={row.key}
        rowKey={row.key}
        depth={row.depth}
        label={label}
        state={summary?.state ?? 'undecided'}
        counts={summary}
        type={row.target.level === 'proposal' ? null : (levelTypes.get(row.key) ?? null)}
        expandable={row.expandable}
        expanded={row.expanded}
        selected={selectedKey === row.key}
        position={positions.get(row.key)}
        invalid={isInvalid}
        revised={levelBadge(row.target.level, revisedIds, ids)}
        decision={levelValue(summary)}
        decisionDisabled={
          !open || (summary !== undefined && summary.applied === summary.total)
        }
        disabledReason={closedReason}
        summary={
          summary && (
            <>
              <LevelCounts
                undecided={summary.undecided}
                accepted={summary.accepted}
                rejected={summary.rejected}
              />
              {decidable &&
                p.changes.length > LARGE_PROPOSAL &&
                row.target.level === 'image' && <ProgressBar summary={summary} />}
            </>
          )
        }
        flags={
          <>
            {hasLock && (
              <span class="review-row-icon" title={t('review.lockedItem')}>
                <Icon name="lock" />
              </span>
            )}
            {hasConflict && (
              <span
                class="review-row-icon review-row-warn"
                title={t('review.hasConflict')}
              >
                <Icon name="warning" />
              </span>
            )}
            {notes.has(row.key) && (
              <span class="review-row-icon" title={t('review.hasNote')}>
                <Icon name="note" />
              </span>
            )}
          </>
        }
        onSelect={() => navigate(row.target)}
        onToggle={() => toggle(row.key)}
        onPointerFocus={focusTree}
        onDecide={(state) => decide(row.target, state)}
      />
    );
  };

  const keys: readonly string[] = flat
    ? flat.filter((r) => r.kind === 'change').map((r) => r.key)
    : rows.map((r) => r.key);

  const onKeyDown = (e: KeyboardEvent) => {
    // On the ✓/✕ the keys belong to the buttons (#961); from any other row child they are the
    // tree's (#2160).
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (
      e.target !== e.currentTarget &&
      (e.target as Element).closest('[data-decision-control]')
    )
      return;
    const at = selectedKey ? keys.indexOf(selectedKey) : -1;
    const go = (index: number) => {
      const key = keys[index];
      if (key === undefined) return;
      e.preventDefault();
      const [level, ...rest] = key.split(':');
      const id = rest.join(':');
      navigate(
        {
          level: level as ReviewTarget['level'],
          id:
            level === 'proposal' || level === 'project' || level === 'canvas' ? null : id,
        },
        false,
      );
    };
    if (e.key === 'ArrowDown') go(Math.min(keys.length - 1, at + 1));
    else if (e.key === 'ArrowUp') go(Math.max(0, at - 1));
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(keys.length - 1);
    else if (e.key === 'Enter' && selected) {
      e.preventDefault();
      navigate(selected, true);
      if (selected.level === 'change' && selected.id !== null) {
        review.requestMark(selected.id);
      }
    } else if (!flat && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const row = rows[at];
      if (!row) return;
      e.preventDefault();
      if (e.key === 'ArrowRight' && row.expandable && !row.expanded) toggle(row.key);
      else if (e.key === 'ArrowLeft' && row.expanded) toggle(row.key);
      else if (e.key === 'ArrowLeft') {
        const parent = parents.get(row.key);
        const index = parent ? keys.indexOf(parent) : -1;
        if (index >= 0) go(index);
      }
    }
  };

  const supersession = d.supersession.value;
  // The X goes away with the notice: focus goes to the list, never to the body.
  const dismissNotice = (dismiss: () => void) => {
    dismiss();
    scroller.current?.focus();
  };
  const allKeys = allNodeKeys(tree);

  return (
    <div class="review-levels">
      <ReviewFilters names={names} />
      {staleFresh.size > 0 && !superseded && (
        <Notice
          tone="warning"
          size="line"
          hint={`${t('review.stale.title')} ${t('review.stale.text', { count: staleFresh.size })}`}
          actions={
            <Button
              size="sm"
              aria-label={t('review.stale.show', { count: staleFresh.size })}
              onClick={() => {
                review.setFilters({ onlyConflicts: true });
                if (review.step('conflict', 1)) canvas.current?.centerSelection();
              }}
            >
              {t('review.stale.showShort')}
            </Button>
          }
          onDismiss={() => dismissNotice(review.dismissStaleNotice)}
        >
          {t('review.stale.short', { count: staleFresh.size })}
        </Notice>
      )}
      {superseded && !review.supersededDismissed.value && (
        <Notice
          tone="warning"
          size="line"
          hint={`${t('review.superseded.title')} ${t('review.superseded.text')}`}
          actions={
            supersession?.by && (
              <OpenNewer id={supersession.by.id} title={supersession.by.title} />
            )
          }
          onDismiss={() => dismissNotice(review.dismissSupersededNotice)}
        >
          {t('review.superseded.short')}
        </Notice>
      )}
      <div class="review-levels-head" role="presentation">
        <span>{t('review.column.name')}</span>
        <span>{t('review.column.summary')}</span>
        <span class="review-levels-tools">
          {!flat && (
            <>
              <IconButton
                icon="expandAll"
                size="sm"
                label={t('review.expandAll')}
                onClick={() => setKeys(new Set())}
              />
              <IconButton
                icon="collapseAll"
                size="sm"
                label={t('review.collapseAll')}
                onClick={() => setKeys(allKeys)}
              />
            </>
          )}
        </span>
      </div>
      <div
        ref={scroller}
        class="review-levels-body"
        role="tree"
        aria-label={t('review.levels')}
        tabIndex={0}
        aria-activedescendant={
          selectedKey && selectedIndex >= win.start && selectedIndex < win.end
            ? rowDomId(selectedKey)
            : undefined
        }
        onKeyDown={onKeyDown}
      >
        <div style={{ height: `${win.before}px` }} aria-hidden="true" />
        {flat
          ? flat.slice(win.start, win.end).map((r) => {
              if (r.kind === 'group') {
                return (
                  <div
                    key={r.key}
                    class="review-group"
                    role="presentation"
                    data-row={r.key}
                    data-group=""
                  >
                    <b>{r.label}</b>
                    <span>{r.count}</span>
                  </div>
                );
              }
              const c = changesById.get(r.id);
              return c ? changeRow(c, r.key, 1) : null;
            })
          : rows.slice(win.start, win.end).map((row) => {
              if (row.target.level !== 'change') return nodeRow(row);
              const c = changesById.get(row.target.id ?? '');
              return c ? changeRow(c, row.key, row.depth) : null;
            })}
        <div style={{ height: `${win.after}px` }} aria-hidden="true" />
        {count === 0 && <p class="muted review-none">{t('review.noneShown')}</p>}
      </div>
      <ShortcutFooter />
    </div>
  );
}

/** Progress bar of large proposals (accepted and rejected). */
export function ProgressBar({
  summary,
  wide,
}: {
  readonly summary: Pick<LevelSummary, 'accepted' | 'rejected' | 'undecided' | 'total'>;
  readonly wide?: boolean;
}) {
  const total = Math.max(1, summary.total);
  return (
    <span
      class={wide ? 'review-progress review-progress-wide' : 'review-progress'}
      role="img"
      aria-label={t('proposals.progressLabel', {
        accepted: summary.accepted,
        rejected: summary.rejected,
        undecided: summary.undecided,
      })}
    >
      <i
        class="review-progress-yes"
        style={{ width: `${(summary.accepted / total) * 100}%` }}
      />
      <i
        class="review-progress-no"
        style={{ width: `${(summary.rejected / total) * 100}%` }}
      />
    </span>
  );
}

/** "Open the new one": the proposal that replaced this one. */
export function OpenNewer({
  id,
  title,
}: {
  readonly id: string;
  readonly title: string;
}) {
  const { openReview } = useReviewCommands();
  return (
    <Button
      size="sm"
      aria-label={t('review.superseded.openNewNamed', { title })}
      onClick={() => openReview(id)}
    >
      {t('review.superseded.openNew')}
    </Button>
  );
}
