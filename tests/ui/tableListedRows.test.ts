import { describe, expect, it } from 'vitest';
import type { TableRow } from '../../src/model';
import { removedAfterSurvivor } from '../../src/ui/review/reviewExtension';
import { listedRows } from '../../src/ui/table/TableGrid';

// The place of a removed table row in a review (stage #5229, RV4, D24): after the row it followed,
// whatever was added in front of it.

const row = (id: string): TableRow => ({ _id: id }) as TableRow;
const ids = (rows: ReturnType<typeof listedRows>) =>
  rows.map((r) => (r.removed ? `-${r.row._id}` : r.row._id));

function extraFor(from: string[], to: string[]) {
  const toSet = new Set(to);
  return {
    added: new Set(to.filter((id) => !from.includes(id))),
    addedLabel: 'New',
    note: null,
    removedRows: removedAfterSurvivor(from.map(row), toSet),
  };
}

describe('listedRows', () => {
  it('puts a removed row after the row it followed, not at its old position', () => {
    const from = ['A', 'B', 'C'];
    const to = ['N', 'A', 'C'];
    expect(ids(listedRows(to.map(row), extraFor(from, to)))).toEqual([
      'N',
      'A',
      '-B',
      'C',
    ]);
  });

  it('keeps several removed rows in order and puts a first one at the front', () => {
    const from = ['X', 'A', 'B', 'C', 'D'];
    const to = ['A', 'N', 'D'];
    expect(ids(listedRows(to.map(row), extraFor(from, to)))).toEqual([
      '-X',
      'A',
      '-B',
      '-C',
      'N',
      'D',
    ]);
  });

  it('is the shown rows with no removed ones', () => {
    expect(ids(listedRows(['A', 'B'].map(row), null))).toEqual(['A', 'B']);
  });
});
