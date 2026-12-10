import { describe, expect, it } from 'vitest';
import { rowOffsets } from '../../src/ui/review/virtualRows';
import {
  groupedRows,
  windowSegments,
  type FlatRow,
  type RowSegment,
} from '../../src/ui/windowedRows';

// The flat rows of the tables (stage #4262, LW1): the order and the keys of the nested tbody rows of
// the List, Incomplete and Notices, and the segments the window draws (spacers and runs by group).

interface Group {
  readonly id: string;
  readonly rows: readonly string[];
}

const groupKey = (g: Group) => g.id;
const rowsOfGroup = (g: Group) => g.rows.map((r) => ({ key: `${g.id}:${r}`, data: r }));
const keysOf = (rows: readonly FlatRow<Group, string>[]) => rows.map((r) => r.key);

/** Offsets of `rows` when each one is `height` tall. */
function offsetsOf(rows: readonly { readonly key: string }[], height = 10): number[] {
  return rowOffsets(
    rows.map((r) => r.key),
    { base: height, measured: new Map(), tall: new Set(), tallGuess: 0 },
  );
}

/** A short form of the segments: `s<height>` for a spacer, `<group>[<from>,<to>)` for a run. */
function shape(segments: readonly RowSegment[]): string[] {
  return segments.map((s) =>
    'spacer' in s
      ? `s${s.spacer}`
      : `${s.focused ? 'f:' : ''}${s.group}[${s.from},${s.to})`,
  );
}

describe('groupedRows', () => {
  it('the List: a header row and then the data rows of each image, canvas first', () => {
    const groups: Group[] = [
      { id: 'canvas', rows: ['m1:own:a1', 'm1:own:a2'] },
      { id: 'I1', rows: ['m2:own:a3', 'm3:empty'] },
      { id: 'I2', rows: [] },
    ];
    const rows = groupedRows(groups, groupKey, rowsOfGroup);
    expect(keysOf(rows)).toEqual([
      'group:canvas',
      'canvas:m1:own:a1',
      'canvas:m1:own:a2',
      'group:I1',
      'I1:m2:own:a3',
      'I1:m3:empty',
      'group:I2',
    ]);
    expect(rows.map((r) => r.group)).toEqual([
      'canvas',
      'canvas',
      'canvas',
      'I1',
      'I1',
      'I1',
      'I2',
    ]);
    expect(rows.map((r) => r.header)).toEqual([
      true,
      false,
      false,
      true,
      false,
      false,
      true,
    ]);
  });

  it('the header row carries its group and the data row its own data', () => {
    const groups: Group[] = [{ id: 'I1', rows: ['a'] }];
    const [header, row] = groupedRows(groups, groupKey, rowsOfGroup);
    expect(header?.header === true && header.data).toBe(groups[0]);
    expect(row?.header === false && row.data).toBe('a');
  });

  it('Incomplete: one group per image with the annotation id as the row key', () => {
    const groups: Group[] = [
      { id: 'I1', rows: [] },
      { id: 'canvas', rows: [] },
    ];
    const rows = groupedRows(groups, groupKey, (g) =>
      (g.id === 'I1' ? ['an-1', 'an-2'] : ['an-3']).map((k) => ({ key: k, data: k })),
    );
    expect(keysOf(rows)).toEqual(['group:I1', 'an-1', 'an-2', 'group:canvas', 'an-3']);
  });

  it('Notices: a single accessibility group', () => {
    const groups: Group[] = [{ id: 'accessibility', rows: [] }];
    const rows = groupedRows(groups, groupKey, () => [
      { key: 'contrast:m1', data: 'x' },
      { key: 'name:m2', data: 'y' },
    ]);
    expect(keysOf(rows)).toEqual(['group:accessibility', 'contrast:m1', 'name:m2']);
    expect(new Set(rows.map((r) => r.group))).toEqual(new Set(['accessibility']));
  });

  it('no groups, no rows', () => {
    expect(groupedRows<Group, string>([], groupKey, rowsOfGroup)).toEqual([]);
  });
});

describe('windowSegments', () => {
  // canvas: header + 3 rows (0-3); I1: header + 4 rows (4-8); I2: header + 3 rows (9-12).
  const rows = groupedRows<Group, string>(
    [
      { id: 'canvas', rows: ['a', 'b', 'c'] },
      { id: 'I1', rows: ['d', 'e', 'f', 'g'] },
      { id: 'I2', rows: ['h', 'i', 'j'] },
    ],
    groupKey,
    rowsOfGroup,
  );
  const offsets = offsetsOf(rows);
  const count = rows.length;

  it('with no window every row is drawn, one run per group and no spacer', () => {
    expect(shape(windowSegments(rows, 0, count, -1, offsets))).toEqual([
      'canvas[0,4)',
      'I1[4,9)',
      'I2[9,13)',
    ]);
  });

  it('with no window and no offsets there is still no spacer', () => {
    expect(shape(windowSegments(rows, 0, count, -1, []))).toEqual([
      'canvas[0,4)',
      'I1[4,9)',
      'I2[9,13)',
    ]);
  });

  it('a middle window sits between two spacers that hold the rows left out', () => {
    expect(shape(windowSegments(rows, 5, 8, -1, offsets))).toEqual([
      's50',
      'I1[5,8)',
      's50',
    ]);
  });

  it('a window at the start has only the spacer after it', () => {
    expect(shape(windowSegments(rows, 0, 3, -1, offsets))).toEqual([
      'canvas[0,3)',
      's100',
    ]);
  });

  it('a window at the end has only the spacer before it', () => {
    expect(shape(windowSegments(rows, 10, count, -1, offsets))).toEqual([
      's100',
      'I2[10,13)',
    ]);
  });

  it('a run that crosses two groups is split by group, with no spacer between the runs', () => {
    expect(shape(windowSegments(rows, 2, 11, -1, offsets))).toEqual([
      's20',
      'canvas[2,4)',
      'I1[4,9)',
      'I2[9,11)',
      's20',
    ]);
  });

  it('a focused row above the window is its own run at its own offset', () => {
    expect(shape(windowSegments(rows, 6, 9, 1, offsets))).toEqual([
      's10',
      'f:canvas[1,2)',
      's40',
      'I1[6,9)',
      's40',
    ]);
  });

  it('a focused row below the window is its own run at its own offset', () => {
    expect(shape(windowSegments(rows, 1, 3, 11, offsets))).toEqual([
      's10',
      'canvas[1,3)',
      's80',
      'f:I2[11,12)',
      's10',
    ]);
  });

  it('a focused row inside the window adds nothing', () => {
    expect(shape(windowSegments(rows, 5, 8, 6, offsets))).toEqual([
      's50',
      'I1[5,8)',
      's50',
    ]);
  });

  it('a focused row right next to the window is a run of its own, with no empty spacer', () => {
    expect(shape(windowSegments(rows, 5, 8, 8, offsets))).toEqual([
      's50',
      'I1[5,8)',
      'f:I1[8,9)',
      's40',
    ]);
  });

  it('a focused index past the rows is ignored', () => {
    expect(shape(windowSegments(rows, 5, 8, 99, offsets))).toEqual([
      's50',
      'I1[5,8)',
      's50',
    ]);
  });

  it('the spacers add up to the rows left out, whatever the window', () => {
    for (const [start, end, focused] of [
      [0, 3, -1],
      [4, 9, 12],
      [7, 13, 0],
      [3, 4, 9],
    ] as const) {
      const segments = windowSegments(rows, start, end, focused, offsets);
      const spacers = segments.reduce(
        (sum, s) => sum + ('spacer' in s ? s.spacer : 0),
        0,
      );
      const drawn = segments.reduce(
        (sum, s) => sum + ('spacer' in s ? 0 : s.to - s.from),
        0,
      );
      expect(spacers + drawn * 10).toBe(offsets[count]);
    }
  });

  it('the spacers carry distinct ids', () => {
    const ids = windowSegments(rows, 6, 8, 1, offsets).flatMap((s) =>
      'spacer' in s ? [s.id] : [],
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('uses the measured heights, not a single row height', () => {
    const tall = rowOffsets(
      rows.map((r) => r.key),
      {
        base: 10,
        measured: new Map([[rows[6]?.key ?? '', 50]]),
        tall: new Set(),
        tallGuess: 0,
      },
    );
    // Rows 0-4 are 10 each (50) before the window at 5-6; the row 6 is 50 tall.
    expect(shape(windowSegments(rows, 5, 7, -1, tall))).toEqual([
      's50',
      'I1[5,7)',
      's60',
    ]);
  });
});
