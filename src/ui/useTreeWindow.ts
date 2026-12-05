import type { RefObject } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  drawnRange,
  rowOffsets,
  scrollTopToShow,
  visibleRows,
} from './review/virtualRows';

// Window of the Marking tree (stage #4083, LP2): above `TREE_WINDOW_FROM` rows the tree draws only the
// ones in view plus an overscan, and two spacers hold the height of the rows left out. Every row has
// the same height, measured from the first row drawn. The scroller is the tool window's body.
// `ReviewLevels.tsx` has its own window (its rows are tall and it has group headers); this one is
// smaller and is not shared with it.

/** Up to this many rows every row is drawn, as the tree always did. */
export const TREE_WINDOW_FROM = 300;
/** Rows drawn above and below the ones in view. */
export const TREE_OVERSCAN = 12;
/** Rows drawn before the first measurement (the first frame, and jsdom). */
export const TREE_UNMEASURED_ROWS = 80;

/** What the last measurement saw: the rows in view, the scroller's height and one row's height. */
interface TreeView {
  readonly first: number;
  readonly last: number;
  readonly viewHeight: number;
  readonly rowHeight: number;
}

const NO_OFFSETS: readonly number[] = [];
const UNMEASURED: TreeView = { first: 0, last: 0, viewHeight: 0, rowHeight: 0 };

export interface TreeWindow {
  /** The rows to draw are `start` to `end` (exclusive), plus the focused one if it is outside. */
  readonly start: number;
  readonly end: number;
  /** `offsets[i]` is where row `i` starts; empty while the tree is not windowed. */
  readonly offsets: readonly number[];
  readonly windowed: boolean;
  /** Key of the row that has focus (the window keeps it drawn), or `null`. */
  readonly focusedKey: string | null;
  /** Brings row `index` into view by scrolling the tool window's body. */
  readonly scrollToRow: (index: number) => void;
}

/** The scroller of a tree list: the body of its tool window. */
function scrollerOf(list: HTMLElement | null): HTMLElement | null {
  return list?.closest<HTMLElement>('[data-window-body]') ?? null;
}

/** Layout read from the DOM: one row's height and where the list starts inside the scroller's content. */
interface TreeLayout {
  readonly rowHeight: number;
  readonly listTop: number;
  readonly scrollTop: number;
  readonly viewHeight: number;
}

function readLayout(list: HTMLElement, scroller: HTMLElement): TreeLayout {
  const row = list.querySelector<HTMLElement>(':scope > li:not([aria-hidden])');
  const scrollTop = scroller.scrollTop;
  const listTop =
    list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scrollTop;
  return {
    rowHeight: row ? row.getBoundingClientRect().height : 0,
    listTop,
    scrollTop,
    viewHeight: scroller.clientHeight,
  };
}

/** The offsets of `keys` when every row is `rowHeight` tall. */
function offsetsOf(keys: readonly string[], rowHeight: number): number[] {
  return rowOffsets(keys, {
    base: rowHeight,
    measured: new Map(),
    tall: new Set(),
    tallGuess: 0,
  });
}

/** Offsets of the last `keys` and row height, so a scroll does not rebuild them. */
interface OffsetsCache {
  keys: readonly string[];
  rowHeight: number;
  offsets: readonly number[];
}

function cachedOffsets(
  cache: { current: OffsetsCache },
  keys: readonly string[],
  rowHeight: number,
) {
  const hit = cache.current;
  if (hit.keys === keys && hit.rowHeight === rowHeight) return hit.offsets;
  const offsets = offsetsOf(keys, rowHeight);
  cache.current = { keys, rowHeight, offsets };
  return offsets;
}

/** The rows in view for a layout. */
function seenIn(layout: TreeLayout, offsets: readonly number[]): TreeView {
  const { first, last } = visibleRows(
    offsets,
    Math.max(0, layout.scrollTop - layout.listTop),
    layout.viewHeight,
  );
  return { first, last, viewHeight: layout.viewHeight, rowHeight: layout.rowHeight };
}

/**
 * A view measured before the rows shrank can point past the end: clamp it so some row is always drawn
 * (a drawn row is what the next measurement reads the row height from).
 */
function clampView(view: TreeView, count: number): TreeView {
  const lastRow = Math.max(0, count - 1);
  return {
    ...view,
    first: Math.min(view.first, lastRow),
    last: Math.min(view.last, lastRow),
  };
}

function sameView(a: TreeView, b: TreeView): boolean {
  return (
    a.first === b.first &&
    a.last === b.last &&
    a.viewHeight === b.viewHeight &&
    a.rowHeight === b.rowHeight
  );
}

/**
 * Follows focus inside the list: while a row has focus, its key is kept (the window draws it even
 * outside the rows in view). Focus never falls to `body` because the window moved.
 */
function useFocusedRow(
  list: RefObject<HTMLUListElement | null>,
  active: boolean,
  measure: () => void,
): { readonly focused: string | null; readonly clear: () => void } {
  const [focused, setFocused] = useState<string | null>(null);
  const clear = useRef(() => setFocused(null)).current;
  useLayoutEffect(() => {
    const el = list.current;
    if (!active || !el) {
      setFocused(null);
      return;
    }
    const rowOf = (node: Element | null) => node?.closest<HTMLElement>('li[data-key]');
    const current = document.activeElement;
    if (current && el.contains(current)) setFocused(rowOf(current)?.dataset.key ?? null);
    const onIn = (e: FocusEvent) => {
      setFocused(rowOf(e.target as Element | null)?.dataset.key ?? null);
      // The browser scrolled the focused row into view: the window follows now, not a frame later.
      measure();
    };
    const onOut = (e: FocusEvent) => {
      if (!el.contains(e.relatedTarget as Node | null)) setFocused(null);
    };
    el.addEventListener('focusin', onIn);
    el.addEventListener('focusout', onOut);
    return () => {
      el.removeEventListener('focusin', onIn);
      el.removeEventListener('focusout', onOut);
    };
  }, [list, active, measure]);
  return { focused, clear };
}

/**
 * The window of the tree: which rows to draw for the scroll position, kept as the first and last row in
 * view so a scroll inside the same rows does not render again.
 */
export function useTreeWindow(
  list: RefObject<HTMLUListElement | null>,
  keys: readonly string[],
): TreeWindow {
  const count = keys.length;
  const windowed = count > TREE_WINDOW_FROM;
  const [view, setView] = useState<TreeView>(UNMEASURED);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const cache = useRef<OffsetsCache>({ keys: [], rowHeight: -1, offsets: [0] });

  const measure = useRef(() => {});
  measure.current = () => {
    const el = list.current;
    const scroller = scrollerOf(el);
    if (!windowed || !el || !scroller) return;
    const layout = readLayout(el, scroller);
    if (layout.rowHeight <= 0 || layout.viewHeight <= 0) return;
    const seen = seenIn(layout, cachedOffsets(cache, keysRef.current, layout.rowHeight));
    setView((v) => (sameView(v, seen) ? v : seen));
  };
  const measureNow = useRef(() => measure.current()).current;

  useLayoutEffect(() => {
    const scroller = scrollerOf(list.current);
    if (!windowed || !scroller) return;
    measureNow();
    scroller.addEventListener('scroll', measureNow, { passive: true });
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(measureNow) : null;
    observer?.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', measureNow);
      observer?.disconnect();
    };
  }, [list, windowed, measureNow]);

  const { focused: focusedRaw, clear: clearFocused } = useFocusedRow(
    list,
    windowed,
    measureNow,
  );
  // A removed row sends no focusout: a key that is no longer in the list is dropped, so it does not come back
  // as focused when its ancestor opens again.
  const focusedKey = focusedRaw !== null && keys.includes(focusedRaw) ? focusedRaw : null;
  useLayoutEffect(() => {
    if (focusedRaw !== null && focusedKey === null) clearFocused();
  }, [focusedRaw, focusedKey, clearFocused]);

  const measured = windowed && view.rowHeight > 0 && view.viewHeight > 0;
  let range = { start: 0, end: count };
  if (windowed) {
    range = measured
      ? drawnRange(count, clampView(view, count), TREE_OVERSCAN)
      : { start: 0, end: Math.min(count, TREE_UNMEASURED_ROWS) };
  }
  const rowHeight = measured ? view.rowHeight : 0;
  const offsets = windowed ? cachedOffsets(cache, keys, rowHeight) : NO_OFFSETS;

  // New rows drawn (a collapse, a scroll, a page switch): measure again.
  const firstKey = keys[range.start];
  const lastKey = keys[range.end - 1];
  useLayoutEffect(
    () => measureNow(),
    [count, range.start, range.end, firstKey, lastKey, measureNow],
  );

  const scrollToRow = (index: number) => {
    const el = list.current;
    const scroller = scrollerOf(el);
    if (!windowed || !el || !scroller) return;
    const layout = readLayout(el, scroller);
    if (layout.rowHeight <= 0) return;
    const all = cachedOffsets(cache, keysRef.current, layout.rowHeight);
    const current = Math.max(0, layout.scrollTop - layout.listTop);
    const next = scrollTopToShow(all, index, current, layout.viewHeight);
    if (next !== current) scroller.scrollTop = next + layout.listTop;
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
