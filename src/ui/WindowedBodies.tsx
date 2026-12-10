import { Fragment, type ComponentChildren } from 'preact';
import { drawnRows, windowSegments, type FlatRow, type RowSegment } from './windowedRows';
import type { RowsWindow } from './useRowsWindow';

// The `tbody` runs of a windowed table (stage #4262): each run of drawn rows in a `tbody` by group,
// and each stretch of rows left out as an inert spacer `tbody`. The classes and the contents of the
// rows stay each view's, through `renderRow`.

/** What every drawn `tr` carries, for the window to measure it and the focus to find it. */
export interface RowAttrs {
  /** The row's key. */
  readonly 'data-row': string;
  /** On a header row, the key of its group. */
  readonly 'data-group'?: string;
}

/**
 * The segments of the window for `rows`: the focused row outside the window is its own run. Not
 * windowed (up to `ROWS_WINDOW_FROM` rows), every row is drawn, one run per group.
 */
export function rowSegments<G, R>(
  rows: readonly FlatRow<G, R>[],
  win: RowsWindow,
): RowSegment[] {
  if (!win.windowed) return windowSegments(rows, 0, rows.length, -1, win.offsets);
  const focused =
    win.focusedKey === null ? -1 : rows.findIndex((r) => r.key === win.focusedKey);
  return windowSegments(rows, win.start, win.end, focused, win.offsets);
}

/** The table's `data-rows` and `data-drawn`: every row (headers included) and the rows drawn. */
export function rowCounts(
  rows: readonly unknown[],
  segments: readonly RowSegment[],
): { readonly 'data-rows': number; readonly 'data-drawn': number } {
  return { 'data-rows': rows.length, 'data-drawn': drawnRows(segments) };
}

/** The attributes of a row's `tr`. */
function attrsOf<G, R>(row: FlatRow<G, R>): RowAttrs {
  return row.header
    ? { 'data-row': row.key, 'data-group': row.group }
    : { 'data-row': row.key };
}

interface WindowedBodiesProps<G, R> {
  readonly rows: readonly FlatRow<G, R>[];
  /** From `rowSegments(rows, win)`. */
  readonly segments: readonly RowSegment[];
  /** Draws a row's `tr`, with `attrs` on it. */
  readonly renderRow: (row: FlatRow<G, R>, attrs: RowAttrs) => ComponentChildren;
  /** The table's columns, for the spacer's cell. */
  readonly columns?: number;
}

/** The `tbody` of a run of rows. */
function Run<G, R>({
  rows,
  from,
  to,
  renderRow,
}: {
  readonly rows: readonly FlatRow<G, R>[];
  readonly from: number;
  readonly to: number;
  readonly renderRow: WindowedBodiesProps<G, R>['renderRow'];
}) {
  const out: ComponentChildren[] = [];
  for (let i = from; i < to; i++) {
    const row = rows[i];
    if (row) out.push(<Fragment key={row.key}>{renderRow(row, attrsOf(row))}</Fragment>);
  }
  return <tbody>{out}</tbody>;
}

/**
 * The key of a run's `tbody`. The run that holds the focused row keeps the group's key whether the row is
 * inside the window or kept outside it, so the browser keeps the focus (a `tbody` that is remounted drops
 * it); when the window has a run of the same group, that run takes `window-<group>` instead.
 */
function runKey(
  segment: Extract<RowSegment, { group: string }>,
  kept: ReadonlySet<string>,
): string {
  return !segment.focused && kept.has(segment.group)
    ? `window-${segment.group}`
    : segment.group;
}

/** The `tbody` of a windowed table: the runs of rows, and the spacers between them. */
export function WindowedBodies<G, R>({
  rows,
  segments,
  renderRow,
  columns = 4,
}: WindowedBodiesProps<G, R>) {
  // The groups whose focused row is kept outside the window.
  const kept = new Set<string>();
  for (const segment of segments)
    if (!('spacer' in segment) && segment.focused) kept.add(segment.group);
  return (
    <>
      {segments.map((segment) =>
        'spacer' in segment ? (
          <tbody key={`spacer-${segment.id}`} aria-hidden="true" class="list-spacer">
            <tr>
              <td colSpan={columns} style={{ height: `${segment.spacer}px` }} />
            </tr>
          </tbody>
        ) : (
          <Run
            key={runKey(segment, kept)}
            rows={rows}
            from={segment.from}
            to={segment.to}
            renderRow={renderRow}
          />
        ),
      )}
    </>
  );
}
