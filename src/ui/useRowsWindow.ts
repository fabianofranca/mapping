import type { RefObject } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  drawnRange,
  rowOffsets,
  scrollTopToShow,
  visibleRows,
} from './review/virtualRows';
import { useFocusedRow } from './useFocusedRow';

// Window of the tables (stage #4262): above `ROWS_WINDOW_FROM` rows (group headers included) the List,
// Incomplete and Notices draw only the rows in view plus an overscan, and spacers hold the height of
// the rows left out. Their rows have different heights (the Content column wraps), so each drawn row is
// measured and kept by key; a row never drawn takes the height of the first data row drawn. The
// scroller is the table's `.list-scroll`, and the rows start below its sticky `thead`. The Tree has its
// own window (`useTreeWindow.ts`: one height, no header) and so does the review (`ReviewLevels.tsx`).

/** Up to this many rows every row is drawn, as the tables always did. */
export const ROWS_WINDOW_FROM = 300;
/** Rows drawn above and below the ones in view. */
export const ROWS_OVERSCAN = 12;
/** Rows drawn before the first measurement (the first frame, and jsdom). */
export const ROWS_UNMEASURED = 80;

/** The row of a focused node in the tables. */
const ROW_SELECTOR = 'tr[data-row]';
/** A height that moved less than this is the same height (fractions of a pixel). */
const HEIGHT_EPSILON = 0.5;
/** How many measurements a scroll to a row may correct itself over while the heights around it settle. */
const SCROLL_PASSES = 12;

/** What the last measurement saw: the rows in view, the view's height and the heights it knew. */
interface RowsView {
  readonly first: number;
  readonly last: number;
  readonly viewHeight: number;
  readonly base: number;
  readonly version: number;
}

const NO_OFFSETS: readonly number[] = [];
const UNMEASURED: RowsView = { first: 0, last: 0, viewHeight: 0, base: 0, version: 0 };

export interface RowsWindow {
  /** The rows to draw are `start` to `end` (exclusive), plus the focused one if it is outside. */
  readonly start: number;
  readonly end: number;
  /** `offsets[i]` is where row `i` starts; empty while the table is not windowed. */
  readonly offsets: readonly number[];
  readonly windowed: boolean;
  /** Key of the row that has focus (the window keeps it drawn), or `null`. */
  readonly focusedKey: string | null;
  /** Brings row `index` into view by scrolling the table's scroller. */
  readonly scrollToRow: (index: number) => void;
}

/** The heights known so far: kept by row key, dropped when the scroller's width changes. */
interface HeightStore {
  readonly heights: Map<string, number>;
  base: number;
  width: number;
  /** Bumped at each change, so the offsets are built again. */
  version: number;
  /** A scroll to a row still settling: its index and key and the measurements left to settle it. */
  target: { index: number; key: string; passes: number } | null;
}

/** Offsets of the last `keys` and heights, so a scroll does not rebuild them. */
interface OffsetsCache {
  keys: readonly string[];
  version: number;
  offsets: readonly number[];
}

function offsetsFor(
  cache: { current: OffsetsCache },
  keys: readonly string[],
  store: HeightStore,
): readonly number[] {
  const hit = cache.current;
  if (hit.keys === keys && hit.version === store.version) return hit.offsets;
  const offsets = rowOffsets(keys, {
    base: store.base,
    measured: store.heights,
    tall: new Set(),
    tallGuess: 0,
  });
  cache.current = { keys, version: store.version, offsets };
  return offsets;
}

/** Reads the height of every drawn row (and the base, from the first data row) into the store. */
function readHeights(table: HTMLElement, store: HeightStore): boolean {
  let changed = false;
  const first = table.querySelector<HTMLElement>('tr[data-row]:not([data-group])');
  const base = first ? first.getBoundingClientRect().height : 0;
  // The base is set once per width: moving it with the first row drawn would shift every row not measured.
  if (base > 0 && store.base <= 0) {
    store.base = base;
    changed = true;
  }
  for (const row of table.querySelectorAll<HTMLElement>(ROW_SELECTOR)) {
    const key = row.dataset.row;
    const height = row.getBoundingClientRect().height;
    if (key === undefined || height <= 0) continue;
    const known = store.heights.get(key);
    if (known === undefined || Math.abs(known - height) >= HEIGHT_EPSILON) {
      store.heights.set(key, height);
      changed = true;
    }
  }
  return changed;
}

/** The scroller's layout: where the rows are scrolled to and how tall their view is (below the `thead`). */
function rowsViewport(
  scroller: HTMLElement,
  table: HTMLElement,
): { readonly scrollTop: number; readonly viewHeight: number } {
  const head = table.querySelector('thead')?.getBoundingClientRect().height ?? 0;
  return {
    scrollTop: scroller.scrollTop,
    viewHeight: Math.max(0, scroller.clientHeight - head),
  };
}

/** A view measured before the rows shrank can point past the end: clamp it so some row is always drawn. */
function clampView(view: RowsView, count: number): RowsView {
  const lastRow = Math.max(0, count - 1);
  return {
    ...view,
    first: Math.min(view.first, lastRow),
    last: Math.min(view.last, lastRow),
  };
}

function sameView(a: RowsView, b: RowsView): boolean {
  return (
    a.first === b.first &&
    a.last === b.last &&
    a.viewHeight === b.viewHeight &&
    a.base === b.base &&
    a.version === b.version
  );
}

/**
 * Settles a scroll to a row: the rows drawn after the jump are measured and move the offsets, so the row
 * may end outside the view. Scroll again, for a few measurements, until the row is drawn, measured, in
 * view and no height moved.
 */
function settleTarget(
  store: HeightStore,
  keys: readonly string[],
  offsets: readonly number[],
  viewport: { readonly scrollTop: number; readonly viewHeight: number },
  scroller: HTMLElement,
  heightsMoved: boolean,
): void {
  const target = store.target;
  if (!target) return;
  if (keys[target.index] !== target.key) {
    // The rows changed under the scroll (a filter, a page switch): the row it aimed at is gone.
    store.target = null;
    return;
  }
  const next = scrollTopToShow(
    offsets,
    target.index,
    viewport.scrollTop,
    viewport.viewHeight,
  );
  const inView = Math.abs(next - viewport.scrollTop) < HEIGHT_EPSILON;
  const drawn = store.heights.has(keys[target.index] ?? '');
  target.passes--;
  if ((inView && drawn && !heightsMoved) || target.passes <= 0) {
    store.target = null;
    return;
  }
  if (!inView) scroller.scrollTop = next;
}

/**
 * The window of a table: which rows to draw for the scroll position, kept as the first and last row in
 * view so a scroll inside the same rows does not render again. `scroller` is the `.list-scroll` and
 * `table` the table inside it; `keys` are the keys of every flat row.
 */
export function useRowsWindow(
  scroller: RefObject<HTMLElement | null>,
  table: RefObject<HTMLElement | null>,
  keys: readonly string[],
): RowsWindow {
  const count = keys.length;
  const windowed = count > ROWS_WINDOW_FROM;
  const [view, setView] = useState<RowsView>(UNMEASURED);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const store = useRef<HeightStore>({
    heights: new Map(),
    base: 0,
    width: 0,
    version: 0,
    target: null,
  }).current;
  const cache = useRef<OffsetsCache>({ keys: [], version: -1, offsets: [0] });

  const measure = useRef(() => {});
  measure.current = () => {
    const scrollerEl = scroller.current;
    const tableEl = table.current;
    if (!windowed || !scrollerEl || !tableEl) return;
    if (scrollerEl.clientWidth !== store.width) {
      // A width change rewraps the rows: the heights known are not true any more.
      store.width = scrollerEl.clientWidth;
      store.heights.clear();
      store.base = 0;
      store.version++;
    }
    const heightsMoved = readHeights(tableEl, store);
    if (heightsMoved) store.version++;
    if (store.base <= 0) return;
    const viewport = rowsViewport(scrollerEl, tableEl);
    if (viewport.viewHeight <= 0) return;
    const offsets = offsetsFor(cache, keysRef.current, store);
    settleTarget(store, keysRef.current, offsets, viewport, scrollerEl, heightsMoved);
    const { first, last } = visibleRows(
      offsets,
      scrollerEl.scrollTop,
      viewport.viewHeight,
    );
    const seen: RowsView = {
      first,
      last,
      viewHeight: viewport.viewHeight,
      base: store.base,
      version: store.version,
    };
    setView((v) => (sameView(v, seen) ? v : seen));
  };
  const measureNow = useRef(() => measure.current()).current;

  useLayoutEffect(() => {
    const scrollerEl = scroller.current;
    if (!windowed || !scrollerEl) return;
    measureNow();
    scrollerEl.addEventListener('scroll', measureNow, { passive: true });
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(measureNow) : null;
    observer?.observe(scrollerEl);
    return () => {
      scrollerEl.removeEventListener('scroll', measureNow);
      observer?.disconnect();
    };
  }, [scroller, windowed, measureNow]);

  const { focused: focusedRaw, clear: clearFocused } = useFocusedRow(
    table,
    windowed,
    measureNow,
    ROW_SELECTOR,
  );
  // A removed row sends no focusout: a key that is no longer in the table is dropped, so it does not come
  // back as focused when its group shows again.
  const focusedKey = focusedRaw !== null && keys.includes(focusedRaw) ? focusedRaw : null;
  useLayoutEffect(() => {
    if (focusedRaw !== null && focusedKey === null) clearFocused();
  }, [focusedRaw, focusedKey, clearFocused]);

  const measured = windowed && view.base > 0 && view.viewHeight > 0;
  let range = { start: 0, end: count };
  if (windowed) {
    range = measured
      ? drawnRange(count, clampView(view, count), ROWS_OVERSCAN)
      : { start: 0, end: Math.min(count, ROWS_UNMEASURED) };
  }
  const offsets = windowed ? offsetsFor(cache, keys, store) : NO_OFFSETS;

  // New rows drawn (a scroll, a page switch, a filter) or new content in them (`keys` follows the listing):
  // measure again.
  const firstKey = keys[range.start];
  const lastKey = keys[range.end - 1];
  useLayoutEffect(
    () => measureNow(),
    [keys, count, range.start, range.end, firstKey, lastKey, measureNow],
  );

  const scrollToRow = (index: number) => {
    const scrollerEl = scroller.current;
    const tableEl = table.current;
    if (!windowed || !scrollerEl || !tableEl) return;
    store.target = { index, key: keysRef.current[index] ?? '', passes: SCROLL_PASSES };
    const viewport = rowsViewport(scrollerEl, tableEl);
    if (store.base > 0 && viewport.viewHeight > 0) {
      const all = offsetsFor(cache, keysRef.current, store);
      const next = scrollTopToShow(all, index, viewport.scrollTop, viewport.viewHeight);
      if (next !== viewport.scrollTop) scrollerEl.scrollTop = next;
    }
    // The window follows right away: the row is drawn when the caller looks for it.
    measureNow();
  };

  return {
    start: range.start,
    end: range.end,
    offsets,
    windowed,
    focusedKey,
    scrollToRow,
  };
}
