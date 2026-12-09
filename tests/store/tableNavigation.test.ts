import { describe, expect, it } from 'vitest';
import type { SpecField, TableRow } from '../../src/model';
import {
  clampLocation,
  crumbsOf,
  goToLevel,
  levelsOf,
  openSubTable,
  locationOfRow,
  schemaOfField,
  selectRow,
  subTableColumns,
  tableAtDepth,
  tabsOf,
  visibleLevels,
  type TableLocation,
  type TableSchema,
} from '../../src/store/tableNavigation';

// Navigation over table levels: pure functions, tested on a synthetic four-level schema
// (prototype D: sections › dishes › groups › extras; a dish has the sub-tables `groups` and `sizes`).

const extras: TableSchema = {
  key: 'extras',
  label: 'Extras',
  rowLabel: 'name',
  columns: [{ key: 'name', label: 'Name' }],
};
const groups: TableSchema = {
  key: 'groups',
  label: 'Groups',
  rowLabel: 'name',
  columns: [
    { key: 'name', label: 'Name' },
    { key: 'extras', label: 'Extras', table: extras },
  ],
};
const sizes: TableSchema = {
  key: 'sizes',
  label: 'Sizes',
  columns: [{ key: 'size', label: 'Size' }],
};
const dishes: TableSchema = {
  key: 'dishes',
  label: 'Dishes',
  rowLabel: 'name',
  columns: [
    { key: 'name', label: 'Name' },
    { key: 'groups', label: 'Groups', table: groups },
    { key: 'sizes', label: 'Sizes', table: sizes },
  ],
};
const sections: TableSchema = {
  key: 'sections',
  label: 'Sections',
  rowLabel: 'name',
  columns: [
    { key: 'name', label: 'Name' },
    { key: 'dishes', label: 'Dishes', table: dishes },
  ],
};

const rows: TableRow[] = [
  {
    _id: 'S1',
    name: 'Mains',
    dishes: [
      {
        _id: 'D1',
        name: 'Pasta',
        groups: [
          { _id: 'G1', name: 'Sauces', extras: [{ _id: 'E1', name: 'Pesto' }] },
          { _id: 'G2', name: 'Cheese' },
        ],
        sizes: [{ _id: 'Z1', size: 'L' }],
      },
      { _id: 'D2' },
    ],
  },
  { _id: 'S2', name: 'Desserts' },
];

const at = (
  steps: TableLocation['steps'],
  rowId: string | null = null,
): TableLocation => ({
  annotationId: 'A1',
  fieldKey: 'sections',
  steps,
  rowId,
});

const deep = at([
  { rowId: 'S1', column: 'dishes' },
  { rowId: 'D1', column: 'groups' },
  { rowId: 'G1', column: 'extras' },
]);

describe('schemaOfField', () => {
  it('maps the columns of a table field with no table on any column', () => {
    const field: Extract<SpecField, { type: 'table' }> = {
      key: 'props',
      label: 'Properties',
      type: 'table',
      rowLabel: 'name',
      columns: [
        { key: 'name', type: 'string', label: 'Name' },
        { key: 'kind', type: 'string' },
      ],
    };
    expect(schemaOfField(field)).toEqual({
      key: 'props',
      label: 'Properties',
      rowLabel: 'name',
      columns: [
        { key: 'name', label: 'Name' },
        { key: 'kind', label: 'kind' },
      ],
    });
  });
});

describe('schemaOfField with nested columns (formatVersion 34)', () => {
  type TableField = Extract<SpecField, { type: 'table' }>;
  const field: TableField = {
    key: 'variations',
    label: 'Variations',
    type: 'table',
    rowLabel: 'section',
    columns: [
      { key: 'section', type: 'string' },
      {
        key: 'options',
        label: 'Options',
        type: 'table',
        rowLabel: 'value',
        columns: [
          { key: 'value', type: 'string' },
          { key: 'extras', type: 'table', columns: [{ key: 'note', type: 'string' }] },
        ],
      },
    ],
  };

  it('fills ColumnSchema.table from a nested column, at every level', () => {
    const schema = schemaOfField(field);
    expect(schema.columns[0]).toEqual({ key: 'section', label: 'section' });
    const options = schema.columns[1]?.table;
    expect(options).toMatchObject({
      key: 'options',
      label: 'Options',
      rowLabel: 'value',
    });
    expect(options?.columns[1]?.table).toMatchObject({
      key: 'extras',
      columns: [{ key: 'note', label: 'note' }],
    });
  });

  it('tableAtDepth follows the steps down to the nested column, null past a stale step', () => {
    const steps = [
      { rowId: 'V1', column: 'options' },
      { rowId: 'O1', column: 'extras' },
    ];
    expect(tableAtDepth(field, steps, 0)).toBe(field);
    expect(tableAtDepth(field, steps, 1)?.key).toBe('options');
    expect(tableAtDepth(field, steps, 2)?.key).toBe('extras');
    expect(tableAtDepth(field, [{ rowId: 'V1', column: 'section' }], 1)).toBeNull();
    expect(tableAtDepth(field, [{ rowId: 'V1', column: 'gone' }], 1)).toBeNull();
  });

  it('locationOfRow gives the rows above a nested row as steps and selects the row', () => {
    const value = [
      {
        _id: 'V1',
        section: 'Color',
        options: [{ _id: 'O1', value: 'Black', extras: [{ _id: 'X1', note: 'gift' }] }],
      },
    ];
    expect(locationOfRow('P', 'variations', field, value, 'V1')).toEqual({
      annotationId: 'P',
      fieldKey: 'variations',
      steps: [],
      rowId: 'V1',
    });
    expect(locationOfRow('P', 'variations', field, value, 'X1')).toEqual({
      annotationId: 'P',
      fieldKey: 'variations',
      steps: [
        { rowId: 'V1', column: 'options' },
        { rowId: 'O1', column: 'extras' },
      ],
      rowId: 'X1',
    });
    // A row that is gone: level 1 with the row selected (the clamp cuts it).
    expect(locationOfRow('P', 'variations', field, value, 'ZZ').steps).toEqual([]);
  });
});

describe('levelsOf', () => {
  it('follows the steps down the four levels', () => {
    const levels = levelsOf(sections, rows, deep);
    expect(levels.map((l) => l.schema.key)).toEqual([
      'sections',
      'dishes',
      'groups',
      'extras',
    ]);
    expect(levels[3]!.rows.map((r) => r._id)).toEqual(['E1']);
    expect(levels[0]!.selectedRowId).toBe('S1');
    expect(levels[0]!.column).toBe('dishes');
    expect(levels[3]!.selectedRowId).toBeNull();
  });

  it('gives one level for no steps and carries the selected row', () => {
    const levels = levelsOf(sections, rows, at([], 'S2'));
    expect(levels).toHaveLength(1);
    expect(levels[0]!.selectedRowId).toBe('S2');
  });

  it('cuts at a step whose row is missing', () => {
    const cut = at([
      { rowId: 'S1', column: 'dishes' },
      { rowId: 'GONE', column: 'groups' },
    ]);
    expect(levelsOf(sections, rows, cut).map((l) => l.schema.key)).toEqual([
      'sections',
      'dishes',
    ]);
  });

  it('cuts at a step whose column is missing or has no sub-table', () => {
    expect(levelsOf(sections, rows, at([{ rowId: 'S1', column: 'nope' }]))).toHaveLength(
      1,
    );
    expect(levelsOf(sections, rows, at([{ rowId: 'S1', column: 'name' }]))).toHaveLength(
      1,
    );
  });
});

describe('visibleLevels', () => {
  const levels = levelsOf(sections, rows, deep);
  it('two gives the last two levels', () => {
    expect(visibleLevels(levels, 'two').map((l) => l.schema.key)).toEqual([
      'groups',
      'extras',
    ]);
  });
  it('two gives one level when there is one', () => {
    expect(visibleLevels(levels.slice(0, 1), 'two')).toHaveLength(1);
  });
  it('columns gives all', () => {
    expect(visibleLevels(levels, 'columns')).toHaveLength(4);
  });
});

describe('crumbsOf', () => {
  const texts = { row: (n: number) => `Row ${n}` };

  it('gives the field label, then the row name and column label per step, the last current', () => {
    const crumbs = crumbsOf(levelsOf(sections, rows, deep), texts);
    expect(crumbs.map((c) => c.label)).toEqual([
      'Sections',
      'Mains',
      'Dishes',
      'Pasta',
      'Groups',
      'Sauces',
      'Extras',
    ]);
    expect(crumbs.map((c) => c.current)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
  });

  it('falls back to "Row n" when the row has no rowLabel value', () => {
    const crumbs = crumbsOf(
      levelsOf(
        sections,
        rows,
        at([
          { rowId: 'S1', column: 'dishes' },
          { rowId: 'D2', column: 'groups' },
        ]),
      ),
      texts,
    );
    expect(crumbs.map((c) => c.label)).toEqual([
      'Sections',
      'Mains',
      'Dishes',
      'Row 2',
      'Groups',
    ]);
  });

  it('marks the only crumb of a one-level table as current', () => {
    const crumbs = crumbsOf(levelsOf(sections, rows, at([])), texts);
    expect(crumbs).toEqual([{ label: 'Sections', level: 0, rowId: null, current: true }]);
  });

  it('points each crumb at the level it opens', () => {
    const crumbs = crumbsOf(levelsOf(sections, rows, deep), texts);
    expect(crumbs[1]).toMatchObject({ label: 'Mains', level: 0, rowId: 'S1' });
    expect(crumbs[2]).toMatchObject({ label: 'Dishes', level: 1, rowId: null });
  });
});

describe('tabsOf', () => {
  it('lists the sibling sub-table columns of a row with more than one', () => {
    expect(tabsOf(dishes)).toEqual([
      { key: 'groups', label: 'Groups' },
      { key: 'sizes', label: 'Sizes' },
    ]);
  });
  it('gives no tabs for a single sub-table column or none', () => {
    expect(tabsOf(sections)).toEqual([]);
    expect(tabsOf(extras)).toEqual([]);
  });
  it('lists the table fields of an annotation with more than one', () => {
    expect(tabsOf([dishes, groups])).toEqual([
      { key: 'dishes', label: 'Dishes' },
      { key: 'groups', label: 'Groups' },
    ]);
    expect(tabsOf([dishes])).toEqual([]);
  });
});

describe('selectRow', () => {
  const levels = levelsOf(sections, rows, deep);

  it('opens the child with the first sub-table column by default', () => {
    const fromTop = selectRow(at([]), levelsOf(sections, rows, at([])), 0, 'S1', null);
    expect(fromTop.steps).toEqual([{ rowId: 'S1', column: 'dishes' }]);
    expect(fromTop.rowId).toBeNull();
  });

  it('opens the column last used at that level', () => {
    const base = at([{ rowId: 'S1', column: 'dishes' }]);
    const ls = levelsOf(sections, rows, base);
    const next = selectRow(base, ls, 1, 'D1', 'sizes');
    expect(next.steps).toEqual([
      { rowId: 'S1', column: 'dishes' },
      { rowId: 'D1', column: 'sizes' },
    ]);
  });

  it('ignores a last column the level does not have', () => {
    const base = at([{ rowId: 'S1', column: 'dishes' }]);
    const next = selectRow(base, levelsOf(sections, rows, base), 1, 'D1', 'gone');
    expect(next.steps[1]).toEqual({ rowId: 'D1', column: 'groups' });
  });

  it('cuts the deeper steps', () => {
    const next = selectRow(deep, levels, 1, 'D2', null);
    expect(next.steps).toEqual([
      { rowId: 'S1', column: 'dishes' },
      { rowId: 'D2', column: 'groups' },
    ]);
  });

  it('only marks the row on a level with no sub-tables', () => {
    const next = selectRow(deep, levels, 3, 'E1', null);
    expect(next.steps).toEqual(deep.steps);
    expect(next.rowId).toBe('E1');
  });
});

describe('openSubTable', () => {
  it('opens a chosen sub-table column and cuts the deeper steps', () => {
    const next = openSubTable(deep, 1, 'D1', 'sizes');
    expect(next.steps).toEqual([
      { rowId: 'S1', column: 'dishes' },
      { rowId: 'D1', column: 'sizes' },
    ]);
    expect(next.rowId).toBeNull();
  });
});

describe('goToLevel', () => {
  it('cuts the path to the level and clears the row', () => {
    const next = goToLevel(deep, 1);
    expect(next.steps).toEqual([{ rowId: 'S1', column: 'dishes' }]);
    expect(next.rowId).toBeNull();
  });
  it('can keep a row selected at that level', () => {
    expect(goToLevel(deep, 0, 'S1')).toMatchObject({ steps: [], rowId: 'S1' });
  });
  it('level 0 leaves no steps', () => {
    expect(goToLevel(deep, 0).steps).toEqual([]);
  });
});

describe('clampLocation', () => {
  it('keeps a location that still holds', () => {
    expect(clampLocation(deep, sections, rows)).toEqual(deep);
  });
  it('cuts the steps whose row left', () => {
    const gone: TableRow[] = [{ ...rows[0]!, dishes: [{ _id: 'D2' }] }, rows[1]!];
    expect(clampLocation(deep, sections, gone).steps).toEqual([
      { rowId: 'S1', column: 'dishes' },
    ]);
  });
  it('clears a rowId whose row left', () => {
    expect(clampLocation(at([], 'S9'), sections, rows).rowId).toBeNull();
    expect(clampLocation(at([], 'S1'), sections, rows).rowId).toBe('S1');
  });
  it('clears the rowId of a cut location', () => {
    const cut = { ...at([{ rowId: 'S9', column: 'dishes' }]), rowId: 'D1' };
    const next = clampLocation(cut, sections, rows);
    expect(next.steps).toEqual([]);
    expect(next.rowId).toBeNull();
  });
});

describe('object columns (stage #4557, OB7, decision 28)', () => {
  type TableField = Extract<SpecField, { type: 'table' }>;
  // `items` has an object column `price` that holds a table `tiers` and a nested object `meta` with a table `notes`.
  const field: TableField = {
    key: 'items',
    type: 'table',
    rowLabel: 'name',
    columns: [
      { key: 'name', type: 'string' },
      {
        key: 'price',
        label: 'Price',
        type: 'object',
        fields: [
          { key: 'amount', type: 'number' },
          {
            key: 'tiers',
            label: 'Tiers',
            type: 'table',
            rowLabel: 'name',
            columns: [{ key: 'name', type: 'string' }],
          },
          {
            key: 'meta',
            type: 'object',
            fields: [
              {
                key: 'notes',
                type: 'table',
                columns: [{ key: 'text', type: 'string' }],
              },
            ],
          },
        ],
      },
    ],
  };
  const rows = [
    {
      _id: 'I1',
      name: 'Hat',
      price: {
        amount: 3,
        tiers: [{ _id: 'T1', name: 'bulk' }],
        meta: { notes: [{ _id: 'N1', text: 'x' }] },
      },
    },
  ];

  it('schemaOfField keeps the inner fields of an object column and lists the tables inside as sub-tables', () => {
    const schema = schemaOfField(field);
    expect(schema.columns[1]?.fields?.map((c) => c.key)).toEqual([
      'amount',
      'tiers',
      'meta',
    ]);
    expect(subTableColumns(schema).map((c) => [c.key, c.label])).toEqual([
      ['price.tiers', 'Price › Tiers'],
      ['price.meta.notes', 'Price › meta › notes'],
    ]);
  });

  it('tableAtDepth follows a dotted step column through objects', () => {
    const steps = [{ rowId: 'I1', column: 'price.tiers' }];
    expect(tableAtDepth(field, steps, 1)?.key).toBe('tiers');
    expect(
      tableAtDepth(field, [{ rowId: 'I1', column: 'price.meta.notes' }], 1)?.key,
    ).toBe('notes');
    // The path must end in a table.
    expect(tableAtDepth(field, [{ rowId: 'I1', column: 'price.amount' }], 1)).toBeNull();
    expect(tableAtDepth(field, [{ rowId: 'I1', column: 'price' }], 1)).toBeNull();
  });

  it('levelsOf reads the next level from the cell at the dotted path, and the crumbs name it', () => {
    const schema = schemaOfField(field);
    const location = {
      annotationId: 'L',
      fieldKey: 'items',
      steps: [{ rowId: 'I1', column: 'price.tiers' }],
      rowId: 'T1',
    };
    const levels = levelsOf(schema, rows as unknown as TableRow[], location);
    expect(levels.map((l) => l.schema.key)).toEqual(['items', 'tiers']);
    expect(levels[1]?.rows.map((r) => r._id)).toEqual(['T1']);
    expect(levels[1]?.selectedRowId).toBe('T1');
    expect(crumbsOf(levels, { row: (n) => `Row ${n}` }).map((c) => c.label)).toEqual([
      'items',
      'Hat',
      'Price › Tiers',
    ]);
  });

  it('selectRow opens the first table inside the object, tabsOf lists both', () => {
    const schema = schemaOfField(field);
    const location = { annotationId: 'L', fieldKey: 'items', steps: [], rowId: null };
    const levels = levelsOf(schema, rows as unknown as TableRow[], location);
    expect(selectRow(location, levels, 0, 'I1', null).steps).toEqual([
      { rowId: 'I1', column: 'price.tiers' },
    ]);
    expect(tabsOf(schema).map((x) => x.key)).toEqual(['price.tiers', 'price.meta.notes']);
  });

  it('a table with no object column has the same schema as before', () => {
    const plain: TableField = {
      key: 'p',
      type: 'table',
      columns: [{ key: 'a', type: 'string' }],
    };
    expect(schemaOfField(plain).columns[0]).toEqual({ key: 'a', label: 'a' });
  });
});
