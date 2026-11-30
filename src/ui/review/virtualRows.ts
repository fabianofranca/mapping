// Geometry of the virtualized review list: rows do not all have the same height (a row that tells
// its perspective wraps to more lines), so the window, the spacers and "scroll to this row" work
// from the offset of each row, not from one row height times an index. Pure, so it is tested
// without layout.

/** What is known about the height of the rows. */
export interface RowSizes {
  /** Height of an ordinary row (0 until one has been measured). */
  readonly base: number;
  /** Heights measured on rows that were drawn, by row key. */
  readonly measured: ReadonlyMap<string, number>;
  /** Keys of the rows expected to be taller than an ordinary one (they tell a perspective). */
  readonly tall: ReadonlySet<string>;
  /** Height guessed for a tall row that was never drawn. */
  readonly tallGuess: number;
}

/** The height of a row: measured when it was drawn, else a guess by its kind. */
export function rowHeight(key: string, sizes: RowSizes): number {
  const measured = sizes.measured.get(key);
  if (measured !== undefined) return measured;
  return sizes.tall.has(key) ? Math.max(sizes.tallGuess, sizes.base) : sizes.base;
}

/** `offsets[i]` is where row `i` starts; `offsets[keys.length]` is the height of the whole list. */
export function rowOffsets(keys: readonly string[], sizes: RowSizes): number[] {
  const offsets = new Array<number>(keys.length + 1);
  let at = 0;
  for (let i = 0; i < keys.length; i++) {
    offsets[i] = at;
    at += rowHeight(keys[i] ?? '', sizes);
  }
  offsets[keys.length] = at;
  return offsets;
}

/** The row that contains the vertical position `y` (the last one past the end, the first before it). */
export function rowAt(offsets: readonly number[], y: number): number {
  const count = offsets.length - 1;
  if (count <= 0) return 0;
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((offsets[mid] ?? 0) <= y) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** The rows in view (`first` to `last`, inclusive) for a scroll position and a window height. */
export function visibleRows(
  offsets: readonly number[],
  scrollTop: number,
  viewHeight: number,
): { readonly first: number; readonly last: number } {
  const first = rowAt(offsets, scrollTop);
  const last = Math.max(first, rowAt(offsets, scrollTop + viewHeight));
  return { first, last };
}

/** The rows to draw (`start` to `end`, exclusive): the visible ones plus `overscan` on each side. */
export function drawnRange(
  count: number,
  visible: { readonly first: number; readonly last: number },
  overscan: number,
): { readonly start: number; readonly end: number } {
  return {
    start: Math.min(count, Math.max(0, visible.first - overscan)),
    end: Math.min(count, visible.last + 2 + overscan),
  };
}

/** The `scrollTop` that brings row `index` into view with the least movement (the current one when it already is). */
export function scrollTopToShow(
  offsets: readonly number[],
  index: number,
  scrollTop: number,
  viewHeight: number,
): number {
  const top = offsets[index] ?? 0;
  const bottom = offsets[index + 1] ?? top;
  if (top < scrollTop) return top;
  if (bottom > scrollTop + viewHeight) return bottom - viewHeight;
  return scrollTop;
}
