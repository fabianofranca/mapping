import { describe, expect, it } from 'vitest';
import {
  drawnRange,
  rowAt,
  rowHeight,
  rowOffsets,
  scrollTopToShow,
  visibleRows,
  type RowSizes,
} from '../../src/ui/review/virtualRows';

// Finding 1 of the /code-review of #2802: the review list holds rows of different heights (the
// ones that tell a perspective wrap to two lines), so the window, the spacers and "scroll to this
// row" work from the offset of each row.

const keys = ['a', 'b', 'p1', 'c', 'p2', 'd'];
const sizes = (over: Partial<RowSizes> = {}): RowSizes => ({
  base: 30,
  measured: new Map(),
  tall: new Set(['p1', 'p2']),
  tallGuess: 60,
  ...over,
});

describe('rowHeight', () => {
  it('uses the measurement, else the guess of its kind', () => {
    const s = sizes({ measured: new Map([['p1', 90]]) });
    expect(rowHeight('p1', s)).toBe(90);
    expect(rowHeight('p2', s)).toBe(60);
    expect(rowHeight('a', s)).toBe(30);
  });

  it('a tall row is never guessed shorter than an ordinary one', () => {
    expect(rowHeight('p1', sizes({ tallGuess: 0 }))).toBe(30);
  });
});

describe('rowOffsets', () => {
  it('adds the real height of each row, not one height times the index', () => {
    expect(rowOffsets(keys, sizes())).toEqual([0, 30, 60, 120, 150, 210, 240]);
  });

  it('a measured tall row moves the ones after it', () => {
    const s = sizes({ measured: new Map([['p1', 90]]) });
    expect(rowOffsets(keys, s)).toEqual([0, 30, 60, 150, 180, 240, 270]);
  });

  it('an empty list is one offset', () => {
    expect(rowOffsets([], sizes())).toEqual([0]);
  });
});

describe('rowAt and visibleRows', () => {
  const offsets = rowOffsets(keys, sizes());

  it('finds the row that contains a position', () => {
    expect(rowAt(offsets, 0)).toBe(0);
    expect(rowAt(offsets, 59)).toBe(1);
    expect(rowAt(offsets, 60)).toBe(2);
    expect(rowAt(offsets, 119)).toBe(2);
    expect(rowAt(offsets, 120)).toBe(3);
    expect(rowAt(offsets, 9999)).toBe(5);
    expect(rowAt(offsets, -5)).toBe(0);
  });

  it('the visible rows follow the heights', () => {
    expect(visibleRows(offsets, 0, 100)).toEqual({ first: 0, last: 2 });
    expect(visibleRows(offsets, 70, 60)).toEqual({ first: 2, last: 3 });
  });
});

describe('drawnRange', () => {
  it('adds the overscan and stays inside the list', () => {
    expect(drawnRange(100, { first: 40, last: 45 }, 12)).toEqual({ start: 28, end: 59 });
    expect(drawnRange(10, { first: 2, last: 4 }, 12)).toEqual({ start: 0, end: 10 });
  });

  it('a window past the end of a shorter list draws nothing', () => {
    expect(drawnRange(5, { first: 40, last: 45 }, 12)).toEqual({ start: 5, end: 5 });
  });
});

describe('scrollTopToShow', () => {
  const offsets = rowOffsets(keys, sizes());

  it('keeps the scroll when the row is in view', () => {
    expect(scrollTopToShow(offsets, 3, 100, 100)).toBe(100);
  });

  it('brings a row above to the top and a row below to the bottom of the window', () => {
    expect(scrollTopToShow(offsets, 1, 100, 100)).toBe(30);
    // Row 5 ("d") spans 210-240; with 100 px in view it ends at the bottom edge.
    expect(scrollTopToShow(offsets, 5, 0, 100)).toBe(140);
  });

  it('counts the height of a tall row, not an ordinary one', () => {
    // Row 2 ("p1") spans 60-120 (two lines): it needs 120 at the bottom edge.
    expect(scrollTopToShow(offsets, 2, 0, 100)).toBe(20);
  });
});
