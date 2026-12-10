// Flat rows of the tables (stage #4262): the List, Incomplete and Notices are one `tbody` per group
// (an image, or the Accessibility section) with a header row and the data rows. To draw only the rows
// in view they are flattened in today's order, and the window picks runs of rows by group. Pure, so it
// is tested without layout; `virtualRows.ts` does the geometry and `useRowsWindow.ts` reads the DOM.

/** A data row as a view lists it: its `tr` key and what the view needs to draw it. */
export interface DataRow<R> {
  readonly key: string;
  readonly data: R;
}

/** The header row of a group: keyed `group:<group key>`. */
export interface HeaderFlatRow<G> {
  readonly header: true;
  readonly key: string;
  /** The group's key (the `tbody` key today). */
  readonly group: string;
  readonly data: G;
}

/** A data row of a group. */
export interface BodyFlatRow<R> {
  readonly header: false;
  readonly key: string;
  readonly group: string;
  readonly data: R;
}

/** One row of the flat table: a group's header row, or one of its data rows. */
export type FlatRow<G, R> = HeaderFlatRow<G> | BodyFlatRow<R>;

/** The key of a group's header row. */
export function headerKey(group: string): string {
  return `group:${group}`;
}

/**
 * Flattens the groups in today's order: for each group its header row, then its data rows. A group
 * with no data rows keeps its header row alone.
 */
export function groupedRows<G, R>(
  groups: readonly G[],
  keyOf: (group: G) => string,
  rowsOf: (group: G) => readonly DataRow<R>[],
): FlatRow<G, R>[] {
  const out: FlatRow<G, R>[] = [];
  for (const group of groups) {
    const groupKey = keyOf(group);
    out.push({ header: true, key: headerKey(groupKey), group: groupKey, data: group });
    for (const row of rowsOf(group)) {
      out.push({ header: false, key: row.key, group: groupKey, data: row.data });
    }
  }
  return out;
}

/** What the window draws, in order: a spacer holding the height of rows left out, or a run of rows. */
export type RowSegment =
  | { readonly spacer: number; readonly id: number }
  | {
      /** The group of every row of the run (a run never crosses two groups). */
      readonly group: string;
      /** The rows `from` to `to` (exclusive) of the flat rows. */
      readonly from: number;
      readonly to: number;
      /** The run is the focused row kept outside the window. */
      readonly focused: boolean;
    };

/** Splits `from..to` by group into runs. */
function runsOf(
  rows: readonly { readonly group: string }[],
  from: number,
  to: number,
  focused: boolean,
): RowSegment[] {
  const runs: RowSegment[] = [];
  let at = from;
  while (at < to) {
    const group = rows[at]?.group ?? '';
    let next = at + 1;
    while (next < to && rows[next]?.group === group) next++;
    runs.push({ group, from: at, to: next, focused });
    at = next;
  }
  return runs;
}

/**
 * The spacers and the runs of drawn rows for the window `start` to `end` (exclusive). A focused row
 * outside the window is its own run at its own offset, with the spacers split around it. `offsets[i]`
 * is where row `i` starts (`rowOffsets`); with none, nothing is left out and there is no spacer. A
 * spacer of zero height is omitted.
 */
export function windowSegments(
  rows: readonly { readonly group: string }[],
  start: number,
  end: number,
  focused: number,
  offsets: readonly number[],
): RowSegment[] {
  const count = rows.length;
  const at = (i: number) => offsets[i] ?? 0;
  const outside = focused >= 0 && focused < count && (focused < start || focused >= end);
  const pieces: { from: number; to: number; focused: boolean }[] = [
    { from: start, to: end, focused: false },
  ];
  if (outside) pieces.push({ from: focused, to: focused + 1, focused: true });
  pieces.sort((a, b) => a.from - b.from);
  const out: RowSegment[] = [];
  let next = 0;
  let id = 0;
  for (const piece of pieces) {
    if (at(piece.from) - at(next) > 0)
      out.push({ spacer: at(piece.from) - at(next), id: id++ });
    out.push(...runsOf(rows, piece.from, piece.to, piece.focused));
    next = piece.to;
  }
  if (at(count) - at(next) > 0) out.push({ spacer: at(count) - at(next), id });
  return out;
}

/** The rows the segments draw (the spacers do not count). */
export function drawnRows(segments: readonly RowSegment[]): number {
  let drawn = 0;
  for (const segment of segments)
    if (!('spacer' in segment)) drawn += segment.to - segment.from;
  return drawn;
}
