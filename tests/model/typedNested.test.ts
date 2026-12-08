// Nested rows in the project (stage #4119, NT2; decision 14): the row operations reach a row at any level of a field's
// tree, `addTableRow` takes a `parent`, a row removed takes its sub-rows, a row moves within its own table, and
// `_id` is unique in the whole tree of the field (`duplicate-row-id`).
import { describe, expect, it } from 'vitest';
import {
  addTableRow,
  getAnnotationIssues,
  ModelError,
  moveTableRow,
  deserialize,
  specFiles,
  removeTableRow,
  SCHEMA_VERSION,
  serialize,
  setTableCell,
  setTableCells,
  validateProject,
  type JsonValue,
  type Project,
} from '../../src/model';
import { walkTableTree, findTableRow } from '../../src/model/tableTree';
import { nestedProject, nestedSpec } from './nestedFixtures';
import { addTypedAnnotation, applyStyle, createStyle, withStyles } from '../../src/model';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof ModelError) return e.code;
    throw e;
  }
  return 'ok';
}

const valuesOf = (p: Project, id: string) =>
  p.annotations.find((a) => a.id === id)!.values!;
const idsOf = (rows: JsonValue | undefined) =>
  (rows as { _id: string }[]).map((r) => r._id);

/** `P` with options `O1`, `O2` under `V1`, `O3` under `V2`, and the extra `X1` under `O1`. */
function filled(): Project {
  let p = nestedProject();
  p = addTableRow(p, 'P', 'variations', 'O1', { rowId: 'V1', column: 'options' });
  p = addTableRow(p, 'P', 'variations', 'O2', { rowId: 'V1', column: 'options' });
  p = addTableRow(p, 'P', 'variations', 'O3', { rowId: 'V2', column: 'options' });
  p = addTableRow(p, 'P', 'variations', 'X1', { rowId: 'O1', column: 'extras' });
  return p;
}

describe('addTableRow with a parent', () => {
  it('adds a row to the sub-table of a row at any level, with the columns defaults', () => {
    const p = filled();
    const v = valuesOf(p, 'P').variations as Record<string, JsonValue>[];
    expect(idsOf(v)).toEqual(['V1', 'V2']);
    expect(idsOf(v[0]!.options)).toEqual(['O1', 'O2']);
    expect(idsOf(v[1]!.options)).toEqual(['O3']);
    const o1 = (v[0]!.options as Record<string, JsonValue>[])[0]!;
    expect(o1).toEqual({
      _id: 'O1',
      value: null,
      state: null,
      extras: [{ _id: 'X1', note: null }],
    });
    // A row with no sub-rows has an empty list.
    expect((v[0]!.options as Record<string, JsonValue>[])[1]!.extras).toEqual([]);
  });

  it('a new top-level row gives its nested column an empty list', () => {
    const v = valuesOf(nestedProject(), 'P').variations as Record<string, JsonValue>[];
    expect(v[0]!.options).toEqual([]);
  });

  it('fails when the parent row is missing, the column is not a table column or is unknown', () => {
    const p = filled();
    expect(
      code(() =>
        addTableRow(p, 'P', 'variations', 'N', { rowId: 'nope', column: 'options' }),
      ),
    ).toBe('not-found');
    expect(
      code(() =>
        addTableRow(p, 'P', 'variations', 'N', { rowId: 'V1', column: 'section' }),
      ),
    ).toBe('invalid-value');
    expect(
      code(() => addTableRow(p, 'P', 'variations', 'N', { rowId: 'V1', column: 'nope' })),
    ).toBe('unknown-field');
    // `extras` is a column of an option, not of a variation.
    expect(
      code(() =>
        addTableRow(p, 'P', 'variations', 'N', { rowId: 'V1', column: 'extras' }),
      ),
    ).toBe('unknown-field');
  });

  it('an id used anywhere in the field tree is a duplicate, at any level', () => {
    const p = filled();
    expect(
      code(() =>
        addTableRow(p, 'P', 'variations', 'O1', { rowId: 'V2', column: 'options' }),
      ),
    ).toBe('duplicate-id');
    expect(
      code(() =>
        addTableRow(p, 'P', 'variations', 'V1', { rowId: 'O1', column: 'extras' }),
      ),
    ).toBe('duplicate-id');
    expect(code(() => addTableRow(p, 'P', 'variations', 'X1'))).toBe('duplicate-id');
  });

  it('does not change the project it was given', () => {
    const p = filled();
    const before = JSON.stringify(p);
    addTableRow(p, 'P', 'variations', 'N', { rowId: 'V1', column: 'options' });
    expect(JSON.stringify(p)).toBe(before);
  });
});

describe('setTableCell(s) on a nested row', () => {
  it('finds the row at any level and sets its cells; the others stay', () => {
    let p = filled();
    p = setTableCell(p, 'P', 'variations', 'O2', 'value', 'White');
    p = setTableCells(p, 'P', 'variations', 'X1', { note: 'dark' });
    const v = valuesOf(p, 'P').variations as Record<string, JsonValue>[];
    const options = v[0]!.options as Record<string, JsonValue>[];
    expect(options[1]!.value).toBe('White');
    expect(options[0]!.value).toBeNull();
    expect((options[0]!.extras as Record<string, JsonValue>[])[0]!.note).toBe('dark');
  });

  it("checks the value against the column of the row's own table", () => {
    const p = filled();
    expect(code(() => setTableCell(p, 'P', 'variations', 'O1', 'state', 'nope'))).toBe(
      'unknown-option',
    );
    expect(code(() => setTableCell(p, 'P', 'variations', 'O1', 'nope', 'x'))).toBe(
      'unknown-field',
    );
    // `note` is a column of an extra, not of an option.
    expect(code(() => setTableCell(p, 'P', 'variations', 'O1', 'note', 'x'))).toBe(
      'unknown-field',
    );
    expect(code(() => setTableCell(p, 'P', 'variations', 'missing', 'value', 'x'))).toBe(
      'not-found',
    );
  });

  it('a whole nested cell is not set by a cell operation: its rows are added through the row operations', () => {
    const p = filled();
    expect(code(() => setTableCell(p, 'P', 'variations', 'V1', 'options', []))).toBe(
      'invalid-value',
    );
  });
});

describe('removeTableRow with sub-rows', () => {
  it('removes a nested row, and a row takes its sub-rows with it', () => {
    let p = removeTableRow(filled(), 'P', 'variations', 'O2');
    let v = valuesOf(p, 'P').variations as Record<string, JsonValue>[];
    expect(idsOf(v[0]!.options)).toEqual(['O1']);
    p = removeTableRow(p, 'P', 'variations', 'V1');
    v = valuesOf(p, 'P').variations as Record<string, JsonValue>[];
    expect(idsOf(v)).toEqual(['V2']);
    expect(JSON.stringify(valuesOf(p, 'P'))).not.toContain('X1');
    expect(code(() => removeTableRow(p, 'P', 'variations', 'O1'))).toBe('not-found');
  });
});

describe('moveTableRow within its own table', () => {
  it('moves a nested row among its siblings only', () => {
    const p = moveTableRow(filled(), 'P', 'variations', 'O2', 0);
    const v = valuesOf(p, 'P').variations as Record<string, JsonValue>[];
    expect(idsOf(v[0]!.options)).toEqual(['O2', 'O1']);
    expect(idsOf(v[1]!.options)).toEqual(['O3']);
    expect(idsOf(v)).toEqual(['V1', 'V2']);
  });

  it('moves a top-level row without touching its sub-rows', () => {
    const p = moveTableRow(filled(), 'P', 'variations', 'V2', 0);
    const v = valuesOf(p, 'P').variations as Record<string, JsonValue>[];
    expect(idsOf(v)).toEqual(['V2', 'V1']);
    expect(idsOf(v[1]!.options)).toEqual(['O1', 'O2']);
  });
});

describe('the tree of a field', () => {
  it('walks every row with its table path, in document order', () => {
    const p = filled();
    const field = nestedSpec().layers[0]!.annotationTypes[0]!.fields[0]!;
    if (field.type !== 'table') throw new Error('table');
    const rows = walkTableTree(valuesOf(p, 'P').variations, field);
    expect(
      rows.map((r) => [r.row._id, r.depth, r.index, r.column, r.parent?.row._id ?? null]),
    ).toEqual([
      ['V1', 1, 0, null, null],
      ['O1', 2, 0, 'options', 'V1'],
      ['X1', 3, 0, 'extras', 'O1'],
      ['O2', 2, 1, 'options', 'V1'],
      ['V2', 1, 1, null, null],
      ['O3', 2, 0, 'options', 'V2'],
    ]);
    expect(rows[2]!.table?.columns.map((c) => c.key)).toEqual(['note']);
    expect(findTableRow(valuesOf(p, 'P').variations, field, 'X1')?.depth).toBe(3);
    expect(findTableRow(valuesOf(p, 'P').variations, field, 'nope')).toBeNull();
  });
});

describe('duplicate-row-id over the whole tree', () => {
  it('the same _id at two levels (or in two sub-tables) is reported once per repeat', () => {
    const p = filled();
    const broken: Project = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'P'
          ? {
              ...a,
              values: {
                ...a.values,
                variations: [
                  {
                    _id: 'V1',
                    section: null,
                    options: [
                      { _id: 'D', value: 'a', state: null, extras: [] },
                      { _id: 'V1', value: 'b', state: null, extras: [] },
                    ],
                  },
                  {
                    _id: 'V2',
                    section: null,
                    options: [{ _id: 'D', value: 'c', state: null, extras: [] }],
                  },
                ],
              },
            }
          : a,
      ),
    };
    const found = validateProject(broken).filter((i) => i.code === 'duplicate-row-id');
    expect(found.map((i) => [i.id, i.otherId]).sort()).toEqual([
      ['P', 'D'],
      ['P', 'V1'],
    ]);
  });
});

describe('round trip', () => {
  it('a project with nested rows survives serialize and parse unchanged', () => {
    const p = filled();
    const text = serialize(p);
    const again = deserialize(text, undefined, specFiles(p));
    if (!again.ok) throw new Error(JSON.stringify(again.error));
    expect(again.specWarnings).toEqual([]);
    expect(again.project).toEqual(p);
    expect(serialize(again.project)).toBe(text);
    expect(again.project.schemaVersion).toBe(SCHEMA_VERSION);
  });
});

describe('pending items of nested cells', () => {
  it('a required cell of a nested row is an item with the row id and its column, at every level', () => {
    const p = filled();
    const issues = getAnnotationIssues(p, 'P');
    const required = issues.filter((i) => i.code === 'required-empty');
    expect(required).toEqual(
      expect.arrayContaining([
        { code: 'required-empty', key: 'variations', rowId: 'O1', column: 'value' },
        { code: 'required-empty', key: 'variations', rowId: 'O2', column: 'value' },
        { code: 'required-empty', key: 'variations', rowId: 'O3', column: 'value' },
        { code: 'required-empty', key: 'variations', rowId: 'X1', column: 'note' },
      ]),
    );
  });

  it('a required nested table with no rows is a pending item on the row that holds it', () => {
    let p = nestedProject();
    p = addTableRow(p, 'P', 'groups', 'G1');
    const issues = getAnnotationIssues(p, 'P').filter((i) => i.key === 'groups');
    expect(issues).toContainEqual({
      code: 'required-empty',
      key: 'groups',
      rowId: 'G1',
      column: 'items',
    });
    p = addTableRow(p, 'P', 'groups', 'I1', { rowId: 'G1', column: 'items' });
    expect(getAnnotationIssues(p, 'P').filter((i) => i.key === 'groups')).toEqual([]);
  });

  it('an invalid value, an unknown column and an unknown option in a nested row', () => {
    const p = filled();
    const broken: Project = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'P'
          ? {
              ...a,
              values: {
                ...a.values,
                variations: [
                  {
                    _id: 'V1',
                    section: 'Color',
                    options: [
                      {
                        _id: 'O1',
                        value: 5,
                        state: 'nope',
                        extras: [{ _id: 'X1', note: 'n', stray: 1 }],
                        other: 'x',
                      },
                      'not a row',
                    ],
                  },
                ],
              },
            }
          : a,
      ),
    };
    const issues = getAnnotationIssues(broken, 'P').filter((i) => i.key === 'variations');
    expect(issues).toEqual(
      expect.arrayContaining([
        { code: 'invalid-value', key: 'variations', rowId: 'O1', column: 'value' },
        { code: 'unknown-option', key: 'variations', rowId: 'O1', column: 'state' },
        { code: 'unknown-field', key: 'variations', rowId: 'O1', column: 'other' },
        { code: 'unknown-field', key: 'variations', rowId: 'X1', column: 'stray' },
        { code: 'invalid-value', key: 'variations', rowId: 'V1', column: 'options' },
      ]),
    );
  });
});

describe('nested rows in a type style', () => {
  const TYPE = { specId: 'nested', typeId: 'picker' } as const;
  const rows: JsonValue = [
    {
      section: 'Color',
      options: [{ value: 'Black', state: 'selected' }, { value: 'White' }],
    },
  ];

  function ids() {
    let n = 0;
    return () => `S${++n}`;
  }

  it('gives every row of the tree an _id and keeps the values', () => {
    const p = createStyle(
      nestedProject(),
      { id: 'ST', type: TYPE, name: 'Colors', values: { variations: rows } },
      { newId: ids() },
    );
    const stored = p.styles![0]!.values.variations as Record<string, JsonValue>[];
    expect(stored[0]).toMatchObject({ _id: 'S1', section: 'Color' });
    const options = stored[0]!.options as Record<string, JsonValue>[];
    expect(options.map((o) => o._id)).toEqual(['S2', 'S3']);
    expect(options[0]).toMatchObject({ value: 'Black', state: 'selected' });
  });

  it('refuses a nested cell the column refuses', () => {
    const bad = [{ options: [{ value: 'Black', state: 'nope' }] }];
    expect(
      code(() =>
        createStyle(nestedProject(), {
          id: 'ST',
          type: TYPE,
          name: 'Bad',
          values: { variations: bad },
        }),
      ),
    ).toBe('unknown-option');
    expect(
      code(() =>
        createStyle(nestedProject(), {
          id: 'ST',
          type: TYPE,
          name: 'Bad',
          values: { variations: [{ options: 'x' }] },
        }),
      ),
    ).toBe('invalid-value');
  });

  it('applying the style copies its nested rows into the annotation', () => {
    let p = createStyle(
      nestedProject(),
      { id: 'ST', type: TYPE, name: 'Colors', values: { variations: rows } },
      { newId: ids() },
    );
    p = addTypedAnnotation(p, {
      id: 'Q',
      markingId: 'M1',
      layerId: p.annotations.find((a) => a.id === 'P')!.layerId,
      type: TYPE,
    });
    p = applyStyle(p, 'Q', 'ST');
    // A table is copied into the annotation (not linked): its nested rows come along, with new ids at every level
    // (docs/FORMAT.md: "copies the copied fields (new row ids)"), so two annotations never share a nested row id.
    const copied = p.annotations.find((a) => a.id === 'Q')!.values!.variations as Record<
      string,
      JsonValue
    >[];
    const options = copied[0]!.options as Record<string, JsonValue>[];
    expect(options.map((o) => o.value)).toEqual(['Black', 'White']);
    const styleIds = ['S1', 'S2', 'S3'];
    for (const row of [copied[0]!, ...options])
      expect(styleIds).not.toContain(row._id as string);
    expect(new Set([copied[0]!._id, ...options.map((o) => o._id)]).size).toBe(3);
    expect(
      getAnnotationIssues(p, 'Q').filter(
        (i) => i.key === 'variations' && i.code !== 'required-empty',
      ),
    ).toEqual([]);
  });

  it("a repeated _id anywhere in the style's tree is style-row-id", () => {
    const p = withStyles(nestedProject(), [
      {
        id: 'ST',
        name: 'Dup',
        type: TYPE,
        values: { variations: [{ _id: 'A', options: [{ _id: 'A' }] }] },
      },
    ]);
    expect(validateProject(p).map((i) => i.code)).toContain('style-row-id');
  });
});
