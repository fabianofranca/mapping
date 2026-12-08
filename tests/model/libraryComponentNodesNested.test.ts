// NT6 (decision 21 of #4119): a `component` node inside a `repeat` may feed a `table` field of the inner component
// from a `table` column of the row (or of an enclosing row), and an instance swap `id` may read an `enum` column at any level.
import { describe, expect, it } from 'vitest';
import { validateLibrary, type LibraryIssue } from '../../src/model/library';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC_PATH = 'lib.spec.json';
const OUTER = 'components/outer.json';

const text = (field: string): Raw => ({
  type: 'text',
  text: { $field: field },
  font: { size: 10, lineHeight: 12 },
});

const frame = (children: Raw[]): Raw => ({
  type: 'frame',
  layout: { type: 'column' },
  children,
});

const component = (id: string, children: Raw[]): Raw => ({
  format: 'mapping-component',
  formatVersion: 4,
  id,
  name: id,
  size: { width: 200, height: 100 },
  template: frame(children),
});

const INNER_FIELDS: Raw[] = [
  { key: 'label', type: 'string' },
  { key: 'rows', type: 'table', columns: [{ key: 'k', type: 'string' }] },
];

const INNER = component('inner', [
  text('label'),
  { type: 'repeat', field: 'rows', template: frame([text('k')]) },
]);

const OUTER_FIELDS: Raw[] = [
  { key: 'title', type: 'string' },
  { key: 'items', type: 'table', columns: [{ key: 'k', type: 'string' }] },
  { key: 'groups', type: 'table', columns: [{ key: 'k', type: 'string' }] },
  {
    key: 'variations',
    type: 'table',
    columns: [
      { key: 'section', type: 'string' },
      { key: 'items', type: 'string' },
      {
        key: 'options',
        type: 'table',
        columns: [
          { key: 'value', type: 'string' },
          { key: 'kind', type: 'enum', options: ['inner', 'other'] },
          { key: 'extras', type: 'table', columns: [{ key: 'note', type: 'string' }] },
        ],
      },
    ],
  },
];

const node = (values: Raw, extra: Raw = {}): Raw => ({
  type: 'component',
  id: 'inner',
  values,
  ...extra,
});

/** A node inside the `variations` repeat, and one inside its `options` repeat. */
const inVariations = (n: Raw): Raw[] => [
  {
    type: 'repeat',
    field: 'variations',
    template: frame([n]),
  },
];
const inOptions = (n: Raw): Raw[] => [
  {
    type: 'repeat',
    field: 'variations',
    template: frame([{ type: 'repeat', field: 'options', template: frame([n]) }]),
  },
];

function build(children: Raw[]) {
  const annotationTypes: Raw[] = [
    { id: 'outer', name: 'Outer', component: OUTER, fields: OUTER_FIELDS },
    {
      id: 'inner',
      name: 'Inner',
      component: 'components/inner.json',
      fields: INNER_FIELDS,
    },
    {
      id: 'other',
      name: 'Other',
      component: 'components/other.json',
      fields: INNER_FIELDS,
    },
  ];
  const spec = {
    format: 'mapping-spec',
    formatVersion: 34,
    id: 'lib',
    name: 'Lib',
    version: 1,
    layers: [{ id: 'l', name: 'L', color: '#112233', annotationTypes }],
  };
  return validateLibrary({
    specPath: SPEC_PATH,
    files: [
      { path: SPEC_PATH, text: JSON.stringify(spec) },
      { path: OUTER, text: JSON.stringify(component('outer', children)) },
      { path: 'components/inner.json', text: JSON.stringify(INNER) },
      { path: 'components/other.json', text: JSON.stringify({ ...INNER, id: 'other' }) },
    ],
  });
}

const brief = (i: LibraryIssue) => [i.path, i.message];
const outerErrors = (report: ReturnType<typeof build>) =>
  report.errors.filter((e) => e.file === OUTER).map(brief);
const TABLE_ONLY = 'the table field "rows" only accepts { "$field": … } of a table field';
const AT = 'template.children[0].template.children[0]';

describe('a component node fed by a sub-table', () => {
  it('a table column of the row feeds the inner table field', () => {
    const report = build(inVariations(node({ rows: { $field: 'options' } })));
    expect(outerErrors(report)).toEqual([]);
  });

  it('a column that is not a table, and a column of the row that shadows a top-level table, are errors at values.<key>', () => {
    const notTable = build(inVariations(node({ rows: { $field: 'section' } })));
    expect(outerErrors(notTable)).toEqual([[`${AT}.values.rows`, TABLE_ONLY]]);
    // `items` is a string column of the row and a table field of the type: the column wins, like in the engine.
    const shadowed = build(inVariations(node({ rows: { $field: 'items' } })));
    expect(outerErrors(shadowed)).toEqual([[`${AT}.values.rows`, TABLE_ONLY]]);
  });

  it('a top-level table field still feeds it, inside or outside a repeat; a column read outside its row does not', () => {
    expect(outerErrors(build(inOptions(node({ rows: { $field: 'groups' } }))))).toEqual(
      [],
    );
    expect(outerErrors(build([node({ rows: { $field: 'groups' } })]))).toEqual([]);
    expect(outerErrors(build([node({ rows: { $field: 'options' } })]))).toEqual([
      [
        'template.children[0].values.rows.$field',
        'the drawing uses the field "options", which the type "outer" does not declare',
      ],
      ['template.children[0].values.rows', TABLE_ONLY],
    ]);
  });

  it('inside the nested repeat, the row own table and the enclosing row table both feed it', () => {
    const own = build(inOptions(node({ rows: { $field: 'extras' } })));
    expect(outerErrors(own)).toEqual([]);
    const outer = build(inOptions(node({ rows: { $field: 'options' } })));
    expect(outerErrors(outer)).toEqual([]);
    // `extras` is a column of the options row: from the variations row it is out of reach.
    const out = build(inVariations(node({ rows: { $field: 'extras' } })));
    expect(outerErrors(out)).toEqual([
      [
        `${AT}.values.rows.$field`,
        'the row drawing uses "extras", which is neither a column of the table "variations" nor a field of the type "outer"',
      ],
      [`${AT}.values.rows`, TABLE_ONLY],
    ]);
  });

  it('an instance swap id reads an enum column at the second level, and its candidates are checked', () => {
    const swap = (extra: Raw = {}): Raw => ({
      type: 'component',
      id: { $field: 'kind' },
      values: {},
      ...extra,
    });
    const report = build(inOptions(swap()));
    // `kind` offers `inner` and `other`; `other` has no `label`-less values to check, both exist and draw.
    expect(outerErrors(report)).toEqual([]);
    const nested = 'template.children[0].template.children[0].template.children[0]';
    const open = build(inOptions({ ...swap(), id: { $field: 'value' } }));
    expect(outerErrors(open)).toEqual([
      [
        `${nested}.id`,
        'the id of a component node must resolve to a known list of types: a literal, $field of an enum field, or $switch/$if with literal results',
      ],
    ]);
  });
});
