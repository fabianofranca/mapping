// CL5 of #3436: the library validator with a `$join` expression: its `field` is a `table` of the type, the `template`
// only reads the table's columns or fields of the type, and the table field counts as used, while its columns are not
// reported as undeclared fields.
import { describe, expect, it } from 'vitest';
import { validateLibrary, type LibraryIssue } from '../../src/model/library';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC_PATH = 'chart.spec.json';

function component(join: Raw = {}): Raw {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'chart',
    name: 'Chart',
    size: { width: 200, height: 100 },
    preview: {
      series: [
        { day: 0, value: 3 },
        { day: 1, value: 5 },
      ],
      ceiling: 10,
      factor: 2,
    },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'path',
          viewBox: [10, 10],
          stroke: { color: '#0000ff', width: 2 },
          d: {
            $join: {
              field: 'series',
              separator: ' ',
              template: {
                $concat: [
                  { $if: { $lt: [{ $field: '$index' }, 1] }, then: 'M', else: 'L' },
                  { $field: 'day' },
                  ' ',
                  { $mul: [{ $field: 'value' }, { $field: 'factor' }] },
                ],
              },
              ...join,
            },
          },
        },
      ],
    },
  };
}

function spec(edit: (raw: Raw) => void = () => undefined): Raw {
  const raw: Raw = {
    format: 'mapping-spec',
    formatVersion: 7,
    id: 'chart',
    name: 'Chart',
    version: 1,
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [
          {
            id: 'chart',
            name: 'Chart',
            component: 'components/chart.json',
            fields: [
              { key: 'title', type: 'string' },
              {
                key: 'series',
                type: 'table',
                columns: [
                  { key: 'day', type: 'number' },
                  { key: 'value', type: 'number' },
                ],
              },
              { key: 'ceiling', type: 'number' },
              { key: 'factor', type: 'number' },
              { key: 'unused', type: 'string' },
            ],
          },
        ],
      },
    ],
  };
  edit(raw);
  return raw;
}

function validate(comp: Raw, edit?: (raw: Raw) => void) {
  return validateLibrary({
    specPath: SPEC_PATH,
    files: [
      { path: SPEC_PATH, text: JSON.stringify(spec(edit)) },
      { path: 'components/chart.json', text: JSON.stringify(comp) },
    ],
  });
}

const brief = (i: LibraryIssue) => [i.severity, i.file, i.path, i.message];
const AT = 'template.children[0].d.$join';

describe('validateLibrary with a $join', () => {
  it('a valid $join passes; the table and the type fields it reads count as used', () => {
    const report = validate(component());
    expect(report.errors).toEqual([]);
    const warnings = report.warnings.map((w) => w.message).join('\n');
    expect(warnings).not.toContain('field "series"');
    expect(warnings).not.toContain('field "factor"');
    // Only the fields no drawing reads remain.
    expect(warnings).toContain('field "unused"');
    expect(warnings).toContain('field "title"');
  });

  it('does not report the columns as undeclared fields of the type', () => {
    const report = validate(component());
    expect(report.errors.map((e) => e.code)).not.toContain('library.fieldUndeclared');
    expect(report.errors.map((e) => e.message).join('\n')).not.toContain('"day"');
    expect(report.errors.map((e) => e.message).join('\n')).not.toContain('"value"');
  });

  it('a field that is not a table is library.joinNotTable, at the $join field', () => {
    const report = validate(component({ field: 'title' }));
    expect(report.errors.map(brief)).toContainEqual([
      'error',
      'components/chart.json',
      `${AT}.field`,
      'the $join joins the rows of "title", which is a string field of the type "chart", not a table',
    ]);
    expect(report.errors.map((e) => e.code)).toContain('library.joinNotTable');
    expect(report.errors.map((e) => e.code)).not.toContain('library.repeatNotTable');
    expect(report.errors.map((e) => e.code)).not.toContain('library.polylineNotTable');
  });

  it('a field the type does not declare is pointed out at the $join field', () => {
    const report = validate(component({ field: 'missing' }));
    expect(report.errors.map(brief)).toContainEqual([
      'error',
      'components/chart.json',
      `${AT}.field`,
      'the drawing uses the field "missing", which the type "chart" does not declare',
    ]);
  });

  it('a name that is neither a column nor a field is library.repeatRowUnknownColumn, in the template', () => {
    const report = validate(component({ template: { $field: 'gone' } }));
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        'components/chart.json',
        `${AT}.template.$field`,
        'the row drawing uses "gone", which is neither a column of the table "series" nor a field of the type "chart"',
      ],
    ]);
    expect(report.errors[0]!.code).toBe('library.repeatRowUnknownColumn');
  });

  it('with no table to read, an unknown name is library.repeatRowUnknown', () => {
    const report = validate(component({ field: 'title', template: { $field: 'gone' } }));
    expect(report.errors.map((e) => e.code)).toContain('library.repeatRowUnknown');
  });

  it('a type field read in the template is allowed and counts as used', () => {
    const report = validate(
      component({ template: { $concat: [{ $field: 'day' }, { $field: 'ceiling' }] } }),
    );
    expect(report.errors).toEqual([]);
    const warnings = report.warnings.map((w) => w.message).join('\n');
    expect(warnings).not.toContain('field "ceiling"');
    // `factor` is no longer read by any drawing.
    expect(warnings).toContain('field "factor"');
  });

  it('a column can shadow a type field of the same name', () => {
    const report = validate(component({ template: { $field: 'factor' } }), (raw) => {
      const table = raw.layers[0].annotationTypes[0].fields[1];
      table.columns.push({ key: 'factor', type: 'number' });
    });
    expect(report.errors).toEqual([]);
  });
});

describe('validateLibrary with a $join inside a repeat (stage #4134)', () => {
  const rowsComponent = (join: Raw = {}): Raw => ({
    format: 'mapping-component',
    formatVersion: 4,
    id: 'chart',
    name: 'Chart',
    size: { width: 200, height: 100 },
    preview: { groups: [{ name: 'Color', options: [{ value: 'Black' }] }] },
    template: {
      type: 'frame',
      layout: { type: 'column' },
      children: [
        {
          type: 'repeat',
          field: 'groups',
          template: {
            type: 'frame',
            children: [
              {
                type: 'text',
                text: {
                  $join: {
                    field: 'options',
                    template: { $concat: [{ $field: 'name' }, { $field: 'value' }] },
                    ...join,
                  },
                },
              },
            ],
          },
        },
      ],
    },
  });
  const nestedSpec = (raw: Raw): void => {
    raw.formatVersion = 34;
    raw.layers[0].annotationTypes[0].fields = [
      {
        key: 'groups',
        type: 'table',
        columns: [
          { key: 'name', type: 'string' },
          {
            key: 'options',
            type: 'table',
            columns: [{ key: 'value', type: 'string' }],
          },
        ],
      },
    ];
  };
  const AT_ROW = 'template.children[0].template.children[0].text.$join';

  it('a $join over a sub-table of the row passes, reading the row’s and its own columns', () => {
    expect(validate(rowsComponent(), nestedSpec).errors).toEqual([]);
  });

  it('a column that is not a table is library.joinNotTable, at the $join field', () => {
    const report = validate(rowsComponent({ field: 'name' }), nestedSpec);
    expect(report.errors.map((e) => [e.code, e.path])).toContainEqual([
      'library.joinNotTable',
      `${AT_ROW}.field`,
    ]);
  });

  it('a name that is neither a column nor a field is library.repeatRowUnknownColumn, in the template', () => {
    const report = validate(rowsComponent({ template: { $field: 'nope' } }), nestedSpec);
    expect(report.errors.map((e) => [e.code, e.path])).toContainEqual([
      'library.repeatRowUnknownColumn',
      `${AT_ROW}.template.$field`,
    ]);
  });
});
