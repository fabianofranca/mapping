// `ref` to a nested row (stage #4119, NT2; decisions 14 and 16): `resolveRef` finds a row by `rowId` anywhere in the
// field's tree, the row is labeled by the `rowLabel` of its own table, accepted by the `tags` of its own table,
// listed as a target, counted when it breaks, and a reference made from a nested cell gives its cell path.
import { describe, expect, it } from 'vitest';
import {
  addTableRow,
  findCellRefTargets,
  findRefTargets,
  getAnnotationIssues,
  getBacklinks,
  isRefAccepted,
  ModelError,
  refLabel,
  refPathText,
  refsBrokenBy,
  refsOf,
  refTargetText,
  removeTableRow,
  resolveRef,
  setFieldValue,
  setTableCell,
  type JsonValue,
  type Project,
  type RefValue,
} from '../../src/model';
import { nestedProject } from './nestedFixtures';

const rowIdOf = (ref: RefValue) => ('rowId' in ref ? ref.rowId : null);
const row = (rowId: string) => ({ annotationId: 'P', key: 'variations', rowId });

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof ModelError) return e.code;
    throw e;
  }
  return 'ok';
}

/** `P`: V1 "Color" (O1 "Black" with the extra X1, O2 "White"), V2 "Size" (O3, no label). */
function world(): Project {
  let p = nestedProject();
  p = addTableRow(p, 'P', 'variations', 'O1', { rowId: 'V1', column: 'options' });
  p = setTableCell(p, 'P', 'variations', 'O1', 'value', 'Black');
  p = addTableRow(p, 'P', 'variations', 'O2', { rowId: 'V1', column: 'options' });
  p = setTableCell(p, 'P', 'variations', 'O2', 'value', 'White');
  p = addTableRow(p, 'P', 'variations', 'O3', { rowId: 'V2', column: 'options' });
  p = addTableRow(p, 'P', 'variations', 'X1', { rowId: 'O1', column: 'extras' });
  return p;
}

describe('resolveRef of a nested row', () => {
  it('finds a row at any level by its id, with its own table and its place in the tree', () => {
    const p = world();
    const o2 = resolveRef(p, row('O2'));
    expect(o2).toMatchObject({ kind: 'row', key: 'variations', index: 1 });
    if (o2?.kind !== 'row') throw new Error('row');
    expect(o2.row._id).toBe('O2');
    expect(o2.table?.rowLabel).toBe('value');
    expect(o2.parents).toEqual([{ rowIndex: 0, column: 'options' }]);
    const x1 = resolveRef(p, row('X1'));
    if (x1?.kind !== 'row') throw new Error('row');
    expect(x1.parents).toEqual([
      { rowIndex: 0, column: 'options' },
      { rowIndex: 0, column: 'extras' },
    ]);
    const v2 = resolveRef(p, row('V2'));
    if (v2?.kind !== 'row') throw new Error('row');
    expect(v2.parents).toEqual([]);
    expect(v2.index).toBe(1);
  });

  it("is broken for a row that is not in the field's tree, and breaks when the row is removed", () => {
    let p = world();
    expect(resolveRef(p, row('nope'))).toBeNull();
    expect(resolveRef(p, { annotationId: 'P', key: 'groups', rowId: 'O1' })).toBeNull();
    p = removeTableRow(p, 'P', 'variations', 'O2');
    expect(resolveRef(p, row('O2'))).toBeNull();
    p = removeTableRow(p, 'P', 'variations', 'V1');
    expect(resolveRef(p, row('O1'))).toBeNull();
    expect(resolveRef(p, row('X1'))).toBeNull();
    expect(resolveRef(p, row('O3'))).not.toBeNull();
  });
});

describe('the label of a nested row', () => {
  it("is the value of the rowLabel column of the row's own table; the position when it is empty", () => {
    const p = world();
    expect(refLabel(p, row('O1'))).toBe('Picker.Black');
    expect(refLabel(p, row('O2'))).toBe('Picker.White');
    expect(refLabel(p, row('V1'))).toBe('Picker.Color');
    // O3 has no `value`: its position in its own table.
    expect(refLabel(p, row('O3'))).toBe('Picker.#1');
    // An extra's table has no `rowLabel`.
    expect(refLabel(p, row('X1'))).toBe('Picker.#1');
    expect(refTargetText(p, row('O2'))).toBe('White');
    expect(refTargetText(p, row('X1'))).toBeNull();
  });
});

describe('accepts.tags with a nested table', () => {
  it("a nested row is accepted by the tags of its own table, not by the field's", () => {
    const p = world();
    expect(isRefAccepted(p, 'C', { tags: ['option'] }, row('O1'))).toBe(true);
    expect(isRefAccepted(p, 'C', { tags: ['variation'] }, row('O1'))).toBe(false);
    expect(isRefAccepted(p, 'C', { tags: ['variation'] }, row('V1'))).toBe(true);
    expect(isRefAccepted(p, 'C', { tags: ['option'] }, row('V1'))).toBe(false);
    // The extras' table has no tags.
    expect(isRefAccepted(p, 'C', { tags: ['option'] }, row('X1'))).toBe(false);
  });

  it('a `ref` field takes a nested row of an accepted table and refuses another', () => {
    let p = world();
    p = setFieldValue(p, 'C', 'pick', row('O3'));
    expect(code(() => setFieldValue(p, 'C', 'pick', row('V1')))).toBe('ref-not-accepted');
    expect(code(() => setFieldValue(p, 'C', 'pick', row('X1')))).toBe('ref-not-accepted');
    expect(code(() => setFieldValue(p, 'C', 'pick', row('nope')))).toBe(
      'ref-not-accepted',
    );
  });

  it('the picker lists the rows of the nested tables that share the tag, with their own tags', () => {
    const p = world();
    const targets = findRefTargets(p, 'C', 'pick');
    expect(targets.map((t) => [t.ref, t.label, t.tags])).toEqual([
      [row('O1'), 'Picker.Black', ['option']],
      [row('O2'), 'Picker.White', ['option']],
      [row('O3'), 'Picker.#1', ['option']],
    ]);
  });
});

describe('references made from the cells of nested rows', () => {
  /** `C.picks`: P1 with the `choice` cell → O1 and the nested row I1 whose `target` cell → O2. */
  function referenced(): Project {
    let p = world();
    p = addTableRow(p, 'C', 'picks', 'P1');
    p = setTableCell(p, 'C', 'picks', 'P1', 'choice', row('O1'));
    p = addTableRow(p, 'C', 'picks', 'I1', { rowId: 'P1', column: 'inner' });
    p = setTableCell(p, 'C', 'picks', 'I1', 'target', row('O2'));
    return p;
  }

  it('a nested ref cell is checked against its own column', () => {
    const p = world();
    let q = addTableRow(p, 'C', 'picks', 'P1');
    q = addTableRow(q, 'C', 'picks', 'I1', { rowId: 'P1', column: 'inner' });
    expect(code(() => setTableCell(q, 'C', 'picks', 'I1', 'target', row('V1')))).toBe(
      'ref-not-accepted',
    );
    expect(code(() => setTableCell(q, 'C', 'picks', 'I1', 'target', row('X1')))).toBe(
      'ref-not-accepted',
    );
    expect(code(() => setTableCell(q, 'C', 'picks', 'I1', 'target', row('O3')))).toBe(
      'ok',
    );
  });

  it('refsOf gives the cell path of a nested cell: the ancestors, the innermost row and its column', () => {
    const refs = refsOf(
      referenced(),
      referenced().annotations.find((a) => a.id === 'C')!,
    );
    expect(refs).toEqual([
      { key: 'picks', ref: row('O1'), rowId: 'P1', column: 'choice', rowIndex: 0 },
      {
        key: 'picks',
        ref: row('O2'),
        rowId: 'I1',
        column: 'target',
        rowIndex: 0,
        parents: [{ rowIndex: 0, column: 'inner' }],
      },
    ]);
    expect(refPathText(refs[0]!)).toBe('picks[1].choice');
    expect(refPathText(refs[1]!)).toBe('picks[1].inner[1].target');
  });

  it('the backlinks of the picker carry the nested cell path and the targets are the nested rows', () => {
    const links = getBacklinks(referenced(), 'P');
    expect(links.map((l) => [refPathText(l), rowIdOf(l.ref)])).toEqual([
      ['picks[1].choice', 'O1'],
      ['picks[1].inner[1].target', 'O2'],
    ]);
  });

  it('removing the row that holds the targets breaks every reference to its sub-rows', () => {
    const p = referenced();
    expect(refsBrokenBy(p, (q) => removeTableRow(q, 'P', 'variations', 'O2'))).toBe(1);
    // V1 takes O1 and O2 with it.
    expect(refsBrokenBy(p, (q) => removeTableRow(q, 'P', 'variations', 'V1'))).toBe(2);
    expect(refsBrokenBy(p, (q) => removeTableRow(q, 'P', 'variations', 'V2'))).toBe(0);
  });

  it("a stored reference to a removed nested row is a pending item with the cell's row and column", () => {
    const p = removeTableRow(referenced(), 'P', 'variations', 'O2');
    expect(getAnnotationIssues(p, 'C')).toContainEqual({
      code: 'broken-ref',
      key: 'picks',
      rowId: 'I1',
      column: 'target',
    });
  });

  it('the targets offered to a nested ref cell are those its own column accepts', () => {
    const p = referenced();
    const targets = findCellRefTargets(p, 'C', 'picks', 'target', undefined, 'I1');
    expect(targets.map((t) => rowIdOf(t.ref))).toEqual(['O1', 'O2', 'O3']);
    // Without the row, the column is looked up in the field's own table: `target` is not there.
    expect(findCellRefTargets(p, 'C', 'picks', 'target')).toEqual([]);
    expect(
      findCellRefTargets(p, 'C', 'picks', 'choice').map((t) => rowIdOf(t.ref)),
    ).toEqual(['O1', 'O2', 'O3']);
  });

  it('a reference value in a project whose type is gone still reads as a cell (any list cell is walked)', () => {
    const p = referenced();
    const untyped: Project = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'C' ? { ...a, type: { specId: 'gone', typeId: 'gone' } } : a,
      ),
    };
    const refs = refsOf(
      untyped,
      untyped.annotations.find((a) => a.id === 'C')!,
    );
    expect(refs.map(refPathText)).toEqual([
      'picks[1].choice',
      'picks[1].inner[1].target',
    ]);
  });
});

describe('a ref cell is a plain JSON value', () => {
  it('stays a ref object in the nested row', () => {
    const p = world();
    let q = addTableRow(p, 'C', 'picks', 'P1');
    q = addTableRow(q, 'C', 'picks', 'I1', { rowId: 'P1', column: 'inner' });
    q = setTableCell(q, 'C', 'picks', 'I1', 'target', row('O1'));
    const picks = q.annotations.find((a) => a.id === 'C')!.values!.picks as Record<
      string,
      JsonValue
    >[];
    expect((picks[0]!.inner as Record<string, JsonValue>[])[0]!.target).toEqual(
      row('O1'),
    );
  });
});
