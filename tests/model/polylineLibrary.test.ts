// CL3 of #3436: the library validator with a `polyline` node: its `field` is a `table` of the type, the row's `x` and `y`
// only read the table's columns or fields of the type, the bounds only read fields of the type, and the table field
// counts as used, while its columns are not reported as undeclared fields.
import { describe, expect, it } from 'vitest';
import { validateLibrary, type LibraryIssue } from '../../src/model/library';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC_PATH = 'chart.spec.json';

function component(node: Raw = {}): Raw {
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
          type: 'polyline',
          field: 'series',
          x: { $field: 'day' },
          y: { $field: 'value' },
          yMax: { $field: 'ceiling' },
          stroke: { color: '#0000ff', width: 2 },
          ...node,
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
const AT = 'template.children[0]';

describe('validateLibrary with a polyline', () => {
  it('a valid polyline passes; the table and the type fields it reads count as used', () => {
    const report = validate(component());
    expect(report.errors).toEqual([]);
    const warnings = report.warnings.map((w) => w.message).join('\n');
    expect(warnings).not.toContain('field "series"');
    expect(warnings).not.toContain('field "ceiling"');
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

  it('a field that is not a table is library.polylineNotTable, at the polyline field', () => {
    const report = validate(component({ field: 'title' }));
    expect(report.errors.map(brief)).toContainEqual([
      'error',
      'components/chart.json',
      `${AT}.field`,
      'the polyline draws the rows of "title", which is a string field of the type "chart", not a table',
    ]);
    expect(report.errors.map((e) => e.code)).toContain('library.polylineNotTable');
    expect(report.errors.map((e) => e.code)).not.toContain('library.repeatNotTable');
  });

  it('a field the type does not declare is pointed out at the polyline field', () => {
    const report = validate(component({ field: 'missing' }));
    expect(report.errors.map(brief)).toContainEqual([
      'error',
      'components/chart.json',
      `${AT}.field`,
      'the drawing uses the field "missing", which the type "chart" does not declare',
    ]);
  });

  it('a name that is neither a column nor a field is library.repeatRowUnknownColumn, in `x` or `y`', () => {
    const report = validate(component({ y: { $field: 'gone' } }));
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        'components/chart.json',
        `${AT}.y.$field`,
        'the row drawing uses "gone", which is neither a column of the table "series" nor a field of the type "chart"',
      ],
    ]);
    expect(report.errors[0]!.code).toBe('library.repeatRowUnknownColumn');
    const inX = validate(component({ x: { $field: 'gone' } }));
    expect(inX.errors.map((e) => e.path)).toEqual([`${AT}.x.$field`]);
  });

  it('with no table to read, an unknown name is library.repeatRowUnknown', () => {
    const report = validate(component({ field: 'title', y: { $field: 'gone' } }));
    expect(report.errors.map((e) => e.code)).toContain('library.repeatRowUnknown');
  });

  it('a type field read in `y` is allowed and counts as used', () => {
    const report = validate(
      component({ y: { $mul: [{ $field: 'value' }, { $field: 'factor' }] } }),
    );
    expect(report.errors).toEqual([]);
    expect(report.warnings.map((w) => w.message).join('\n')).not.toContain(
      'field "factor"',
    );
  });

  it('a column in a bound is an undeclared field: the bounds read the type fields only', () => {
    const report = validate(component({ xMin: { $field: 'day' } }));
    expect(report.errors.map(brief)).toContainEqual([
      'error',
      'components/chart.json',
      `${AT}.xMin.$field`,
      'the drawing uses the field "day", which the type "chart" does not declare',
    ]);
  });

  it('a column can shadow a type field of the same name', () => {
    const report = validate(component({ y: { $field: 'factor' } }), (raw) => {
      const table = raw.layers[0].annotationTypes[0].fields[1];
      table.columns.push({ key: 'factor', type: 'number' });
    });
    expect(report.errors).toEqual([]);
  });
});

describe('validateLibrary with a polyline inside a repeat (stage #4134)', () => {
  const rowsComponent = (line: Raw = {}): Raw => ({
    format: 'mapping-component',
    formatVersion: 4,
    id: 'chart',
    name: 'Chart',
    size: { width: 200, height: 100 },
    preview: {
      series: [{ name: 'A', color: '#f00', points: [{ day: 0, value: 1 }] }],
    },
    template: {
      type: 'frame',
      layout: { type: 'column' },
      children: [
        {
          type: 'repeat',
          field: 'series',
          template: {
            type: 'frame',
            children: [
              {
                type: 'polyline',
                field: 'points',
                x: { $field: 'day' },
                y: { $field: 'value' },
                range: 'shared',
                width: 100,
                height: 50,
                stroke: { color: { $field: 'color' }, width: 1 },
                ...line,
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
        key: 'series',
        type: 'table',
        columns: [
          { key: 'name', type: 'string' },
          { key: 'color', type: 'string' },
          {
            key: 'points',
            type: 'table',
            columns: [
              { key: 'day', type: 'number' },
              { key: 'value', type: 'number' },
            ],
          },
        ],
      },
    ];
  };
  const AT_ROW = 'template.children[0].template.children[0]';

  it('a polyline over a sub-table of the row passes, reading its own and the row’s columns', () => {
    expect(validate(rowsComponent(), nestedSpec).errors).toEqual([]);
  });

  it('a column that is not a table is library.polylineNotTable, at the polyline field', () => {
    const report = validate(rowsComponent({ field: 'name' }), nestedSpec);
    expect(report.errors.map((e) => [e.code, e.path])).toContainEqual([
      'library.polylineNotTable',
      `${AT_ROW}.field`,
    ]);
  });

  it('a name that is neither a column nor a field is library.repeatRowUnknownColumn, in y', () => {
    const report = validate(rowsComponent({ y: { $field: 'nope' } }), nestedSpec);
    expect(report.errors.map((e) => [e.code, e.path])).toContainEqual([
      'library.repeatRowUnknownColumn',
      `${AT_ROW}.y.$field`,
    ]);
  });
});
