// Custom table columns (stage #5100, A1; decisions 13 to 17): `tableColumnsOf` (annotation > style > declared), every
// column operation with its conversions and the `fixed-column` refusal, the `column-type` and unknown-column pending
// items, `detachStyle` copying the columns and a reset dropping them.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import {
  addColumn,
  getAnnotationIssues,
  convertCell,
  createStyle,
  detachStyle,
  applyStyle,
  moveColumn,
  removeColumn,
  renameColumn,
  resetColumns,
  convertAnnotationToFree,
  updateStyle,
  resetStyle,
  resetStyleField,
  styleOverrides,
  retypeColumn,
  tableColumnsOf,
  parseSpecText,
  validateProject,
  type Project,
} from '../../src/model';
import {
  ann,
  colsProject,
  colsSpec,
  counter,
  FIELD,
  SPEC_ID,
  specText,
  withItems,
} from './tableColumnsFixture';

const holder = { annotationId: 'A1' } as const;
const ids = (p: Project, id = 'A1') =>
  tableColumnsOf(p, ann(p, id), FIELD).columns.map((c) => c.id);

/** A project with a style `S1` of the type that sets `columns` (`price` + `note`), and A1 using it. */
function styled() {
  let p = colsProject();
  p = createStyle(p, {
    id: 'S1',
    type: { specId: SPEC_ID, typeId: 'chip' },
    name: 'S',
    values: {},
  });
  p = addColumn(p, { styleId: 'S1' }, FIELD, { newId: counter('s') });
  return applyStyle(p, 'A1', 'S1');
}

describe('tableColumnsOf', () => {
  it('reads the declared columns, with fixed and required, when nothing is stored', () => {
    const p = colsProject();
    const r = tableColumnsOf(p, ann(p), FIELD);
    expect(r.from).toBe('spec');
    expect(r.columns).toEqual([
      { id: 'name', name: 'name', type: 'string', fixed: true, required: true },
      { id: 'qty', name: 'qty', type: 'number', fixed: false, required: false },
    ]);
  });

  it('prefers the annotation list over the style list over the declared columns, and memoizes', () => {
    const p = styled();
    expect(tableColumnsOf(p, ann(p), FIELD).from).toBe('style');
    expect(tableColumnsOf(p, ann(p), FIELD)).toBe(tableColumnsOf(p, ann(p), FIELD));
    const own = addColumn(p, holder, FIELD, { newId: counter('a') });
    expect(tableColumnsOf(own, ann(own), FIELD).from).toBe('annotation');
    expect(ids(own)).toHaveLength(4);
  });
});

describe('column operations', () => {
  it('adds "Column N" of type string at the end and writes the whole list on the first change', () => {
    const p = addColumn(colsProject(), holder, FIELD, { newId: counter('x') });
    expect(ann(p).columns?.[FIELD]).toEqual([
      { id: 'name', name: 'name', type: 'string' },
      { id: 'qty', name: 'qty', type: 'number' },
      { id: 'cx1', name: 'Column 3', type: 'string' },
    ]);
  });

  it('renames keeping the id and the values, and refuses an empty or repeated name', () => {
    let p = addColumn(colsProject(), holder, FIELD, { newId: counter('x') });
    p = withItems(p, [{ _id: 'r1', cx1: 'v' }]);
    const renamed = renameColumn(p, holder, FIELD, 'cx1', '  Peso ');
    expect(ann(renamed).columns?.[FIELD]?.[2]).toEqual({
      id: 'cx1',
      name: 'Peso',
      type: 'string',
    });
    expect(ann(renamed).values?.[FIELD]).toEqual([{ _id: 'r1', cx1: 'v' }]);
    expect(() => renameColumn(p, holder, FIELD, 'cx1', ' ')).toThrow(
      /column-name-empty|empty/,
    );
    expect(() => renameColumn(p, holder, FIELD, 'cx1', 'QTY')).toThrow();
  });

  it('retypes converting each cell and keeps a cell that does not convert', () => {
    let p = addColumn(colsProject(), holder, FIELD, { newId: counter('x') });
    p = withItems(p, [
      { _id: 'r1', cx1: '1,5' },
      { _id: 'r2', cx1: 'abc' },
      { _id: 'r3' },
      { _id: 'r4', _section: 'S' },
    ]);
    const toNumber = retypeColumn(p, holder, FIELD, 'cx1', 'number');
    expect(ann(toNumber).values?.[FIELD]).toEqual([
      { _id: 'r1', cx1: 1.5 },
      { _id: 'r2', cx1: 'abc' },
      { _id: 'r3' },
      { _id: 'r4', _section: 'S' },
    ]);
    const issues = getAnnotationIssues(toNumber, 'A1');
    expect(issues.filter((i) => i.code === 'column-type')).toEqual([
      { code: 'column-type', key: FIELD, rowId: 'r2', column: 'cx1' },
    ]);
  });

  it('converts text to boolean and back to text', () => {
    expect(['true', 'Yes', 'SIM', '1'].map((v) => convertCell(v, 'boolean'))).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(
      ['false', 'No', 'n\u00e3o', 'NAO', '0'].map((v) => convertCell(v, 'boolean')),
    ).toEqual([false, false, false, false, false]);
    expect(convertCell('maybe', 'boolean')).toBeUndefined();
    expect(convertCell(true, 'string')).toBe('true');
    expect(convertCell(2.5, 'string')).toBe('2.5');
    expect(convertCell('1.5', 'number')).toBe(1.5);
    expect(convertCell('x', 'number')).toBeUndefined();
  });

  it('moves a column to any position, a fixed one too', () => {
    let p = addColumn(colsProject(), holder, FIELD, { newId: counter('x') });
    p = moveColumn(p, holder, FIELD, 'name', 2);
    expect(ids(p)).toEqual(['qty', 'cx1', 'name']);
    p = moveColumn(p, holder, FIELD, 'name', 0);
    expect(ids(p)).toEqual(['name', 'qty', 'cx1']);
    expect(() => moveColumn(p, holder, FIELD, 'cx1', 9)).toThrow();
  });

  it('removes a column and its cells in every row, but not the last one', () => {
    let p = withItems(colsProject(), [
      { _id: 'r1', name: 'a', qty: 2 },
      { _id: 's1', _section: 'S' },
    ]);
    p = removeColumn(p, holder, FIELD, 'qty');
    expect(ann(p).values?.[FIELD]).toEqual([
      { _id: 'r1', name: 'a' },
      { _id: 's1', _section: 'S' },
    ]);
    expect(ids(p)).toEqual(['name']);
    expect(() => removeColumn(p, holder, FIELD, 'name')).toThrow();
  });

  it('refuses rename, retype and remove of a fixed column with fixed-column', () => {
    const p = colsProject();
    for (const run of [
      () => renameColumn(p, holder, FIELD, 'name', 'Other'),
      () => retypeColumn(p, holder, FIELD, 'name', 'number'),
      () => removeColumn(p, holder, FIELD, 'name'),
    ]) {
      expect(run).toThrowError(expect.objectContaining({ code: 'fixed-column' }));
    }
  });

  it('refuses a field that is not a customColumns table and an unknown column', () => {
    const p = colsProject();
    expect(() => addColumn(p, holder, 'plain')).toThrowError(
      expect.objectContaining({ code: 'not-custom-columns' }),
    );
    expect(() => renameColumn(p, holder, FIELD, 'nope', 'x')).toThrowError(
      expect.objectContaining({ code: 'unknown-column' }),
    );
  });

  it('writes a style list when the holder is a style and never an empty entry', () => {
    let p = createStyle(colsProject(), {
      id: 'S1',
      type: { specId: SPEC_ID, typeId: 'chip' },
      name: 'S',
      values: {},
    });
    p = addColumn(p, { styleId: 'S1' }, FIELD, { newId: counter('s') });
    expect(p.styles?.[0]?.columns?.[FIELD]).toHaveLength(3);
    expect(ann(p).columns).toBeUndefined();
  });
});

describe('pending items', () => {
  it('a value under an id that is not a current column is an unknown-field item and stays stored', () => {
    const p = withItems(colsProject(), [{ _id: 'r1', name: 'a', gone: 'x' }]);
    expect(getAnnotationIssues(p, 'A1')).toContainEqual({
      code: 'unknown-field',
      key: FIELD,
      rowId: 'r1',
      column: 'gone',
    });
    expect(ann(p).values?.[FIELD]).toEqual([{ _id: 'r1', name: 'a', gone: 'x' }]);
  });

  it('an empty required fixed column is required-empty, and a section row has no cells and a trimmed title', () => {
    const p = withItems(colsProject(), [
      { _id: 'r1' },
      { _id: 's1', _section: 'ok', name: 'cell' },
      { _id: 's2', _section: ' x ' },
    ]);
    const issues = getAnnotationIssues(p, 'A1');
    expect(issues).toContainEqual({
      code: 'required-empty',
      key: FIELD,
      rowId: 'r1',
      column: 'name',
    });
    expect(issues).toContainEqual({
      code: 'unknown-field',
      key: FIELD,
      rowId: 's1',
      column: 'name',
    });
    expect(issues).toContainEqual({
      code: 'invalid-value',
      key: FIELD,
      rowId: 's2',
      column: '_section',
    });
  });
});

describe('style link', () => {
  it('detachStyle copies the resolved style columns into the annotation', () => {
    const p = styled();
    const detachedP = detachStyle(p, 'A1');
    expect(ann(detachedP).style).toBeUndefined();
    expect(ann(detachedP).columns?.[FIELD]).toEqual(p.styles?.[0]?.columns?.[FIELD]);
  });

  it('resetting the field or the style drops the annotation own list', () => {
    const p = addColumn(styled(), holder, FIELD, { newId: counter('a') });
    expect(ann(p).columns?.[FIELD]).toBeDefined();
    expect(ann(resetStyleField(p, 'A1', FIELD)).columns).toBeUndefined();
    expect(ann(resetStyle(p, 'A1')).columns).toBeUndefined();
    expect(ann(resetColumns(p, 'A1', FIELD)).columns).toBeUndefined();
    expect(
      tableColumnsOf(
        resetColumns(p, 'A1', FIELD),
        ann(resetColumns(p, 'A1', FIELD)),
        FIELD,
      ).from,
    ).toBe('style');
  });

  it('resetting drops the own columns only: the rows stay the note data (CL2, R126.9)', () => {
    const rows = [{ _id: 'r1', price: '3' }];
    const p = withItems(
      addColumn(styled(), holder, FIELD, { newId: counter('a') }),
      rows,
    );
    for (const reset of [resetStyleField(p, 'A1', FIELD), resetStyle(p, 'A1')]) {
      expect(ann(reset).columns).toBeUndefined();
      expect(ann(reset).values?.[FIELD]).toEqual(rows);
    }
  });

  it('a project of this fixture has no invariant problem', () => {
    expect(validateProject(styled())).toEqual([]);
  });
});

describe('the spec keys of decision 12', () => {
  const errorsOf = (edit: (spec: Record<string, any>) => void) => {
    const parsed = parseSpecText(specText(edit));
    return parsed.ok ? [] : parsed.errors;
  };
  const field = (spec: Record<string, any>) =>
    spec.layers[0].annotationTypes[0].fields[0];

  it('the fixture spec is valid', () => {
    expect(errorsOf(() => undefined)).toEqual([]);
  });

  it('every key is only allowed from the resources version', () => {
    const errors = errorsOf((s) => {
      s.formatVersion = 40;
    });
    expect(errors.join('\n')).toMatch(
      /customColumns.*only allowed with formatVersion 41/,
    );
    expect(errors.join('\n')).toMatch(/sections.*only allowed with formatVersion 41/);
    expect(errors.join('\n')).toMatch(/fixed.*only allowed with formatVersion 41/);
  });

  it('a declared column of a customColumns table is a string or a number', () => {
    const errors = errorsOf((s) =>
      field(s).columns.push({ key: 'on', type: 'enum', options: ['a'] }),
    );
    expect(errors.join('\n')).toMatch(/string or a number/);
  });

  it('required is allowed only on a fixed column', () => {
    const errors = errorsOf((s) =>
      field(s).columns.push({ key: 'req', type: 'string', required: true }),
    );
    expect(errors.join('\n')).toMatch(/only a fixed column can be required/);
  });

  it('fixed needs customColumns on its table', () => {
    const errors = errorsOf((s) => {
      delete field(s).customColumns;
    });
    expect(errors.join('\n')).toMatch(
      /only allowed on a column of a table with customColumns/,
    );
  });

  it('customColumns and sections are for a top-level table only', () => {
    const nested = errorsOf((s) =>
      field(s).columns.push({
        key: 'inner',
        type: 'table',
        columns: [{ key: 'x', type: 'string' }],
      }),
    );
    expect(nested.join('\n')).toMatch(/string or a number/);
    const onString = errorsOf((s) =>
      s.layers[0].annotationTypes[0].fields.push({
        key: 'm',
        type: 'string',
        sections: true,
      }),
    );
    expect(onString.join('\n')).toMatch(/only allowed in a table/);
    const innerFlag = errorsOf((s) =>
      s.layers[0].annotationTypes[0].fields[1].columns.push({
        key: 'deep',
        type: 'table',
        customColumns: true,
        columns: [{ key: 'x', type: 'string' }],
      }),
    );
    expect(innerFlag.join('\n')).toMatch(/only allowed on a top-level table/);
  });
});

describe('review fixes (stage #5100, A1)', () => {
  it('updating a style keeps the custom cells and the section rows of its table', () => {
    let p = createStyle(colsProject(), {
      id: 'S1',
      type: { specId: SPEC_ID, typeId: 'chip' },
      name: 'S',
      values: {},
    });
    p = addColumn(p, { styleId: 'S1' }, FIELD, { newId: counter('s') });
    const id = p.styles?.[0]?.columns?.[FIELD]?.[2]?.id ?? '';
    const rows = [
      { _id: 'R1', name: 'Wood', [id]: 'x' },
      { _id: 'R2', _section: 'Hardware' },
    ];
    p = updateStyle(p, 'S1', { values: { [FIELD]: rows as never } });
    expect(p.styles?.[0]?.values[FIELD]).toEqual(rows);
  });

  it('a reset keeps the own columns of a table the style sets nothing for', () => {
    let p = createStyle(colsProject(), {
      id: 'S1',
      type: { specId: SPEC_ID, typeId: 'chip' },
      name: 'S',
      values: { plain: [{ text: 'a' }] },
    });
    p = applyStyle(p, 'A1', 'S1');
    p = addColumn(p, holder, FIELD, { newId: counter('a') });
    expect(ann(resetStyle(p, 'A1')).columns?.[FIELD]).toHaveLength(3);
    expect(ann(resetStyleField(p, 'A1', 'plain')).columns?.[FIELD]).toHaveLength(3);
  });

  it('a section row does not satisfy a required table', () => {
    const spec = colsSpec(
      (s) => (s.layers[0].annotationTypes[0].fields[0].required = true),
    );
    const p = withItems(colsProject(spec), [{ _id: 'S', _section: 'Hardware' }]);
    const codes = getAnnotationIssues(p, 'A1').map((i) => i.code);
    expect(codes).toContain('required-empty');
  });

  it('converting to free drops the columns', () => {
    const p = addColumn(colsProject(), holder, FIELD, { newId: counter('a') });
    const free = ann(convertAnnotationToFree(p, 'A1'));
    expect(free.type).toBeNull();
    expect(free.columns).toBeUndefined();
  });
});

describe('applying a style that declares columns (fix CL1, 2.5)', () => {
  it('drops the annotation own columns even when the style sets no value for the table', () => {
    let p = colsProject();
    p = addColumn(p, holder, FIELD, { newId: counter('a') });
    expect(ann(p).columns?.[FIELD]).toBeDefined();
    p = createStyle(p, {
      id: 'S1',
      type: { specId: SPEC_ID, typeId: 'chip' },
      name: 'S',
      values: {},
    });
    p = addColumn(p, { styleId: 'S1' }, FIELD, { newId: counter('s') });
    const applied = applyStyle(p, 'A1', 'S1');
    expect(ann(applied).columns).toBeUndefined();
    expect(tableColumnsOf(applied, ann(applied), FIELD).from).toBe('style');
  });
});

describe('own columns over a style that sets columns (fix CL1, 2.6)', () => {
  it('counts as a change, and Reset drops them so the columns come from the style again', () => {
    const p = addColumn(styled(), holder, FIELD, { newId: counter('a') });
    expect(tableColumnsOf(p, ann(p), FIELD).from).toBe('annotation');
    expect(styleOverrides(p, ann(p))).toContain(FIELD);
    const reset = resetStyle(p, 'A1');
    expect(styleOverrides(reset, ann(reset))).toEqual([]);
    expect(tableColumnsOf(reset, ann(reset), FIELD).from).toBe('style');
  });
});
