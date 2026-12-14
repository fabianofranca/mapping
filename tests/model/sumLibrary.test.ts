// C1 of #5128: the library validator with a `$sum` expression: its `field` is a `table` of the type (else
// `library.sumNotTable`), the `template` only reads the table's columns or fields of the type, and the table field
// counts as used, while its columns are not reported as undeclared fields.
import { describe, expect, it } from 'vitest';
import { validateLibrary } from '../../src/model/library';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC_PATH = 'donut.spec.json';

function component(sum: Raw = {}): Raw {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'donut',
    name: 'Donut',
    size: { width: 100, height: 100 },
    preview: { slices: [{ value: 1 }, { value: 3 }], scale: 2 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'repeat',
          field: 'slices',
          template: {
            type: 'frame',
            children: [
              {
                type: 'ellipse',
                width: 100,
                height: 100,
                stroke: { color: '#0000ff', width: 4 },
                sweepAngle: {
                  $mul: [
                    360,
                    {
                      $div: [
                        { $field: 'value' },
                        {
                          $sum: {
                            field: 'slices',
                            template: {
                              $mul: [{ $field: 'value' }, { $field: 'scale' }],
                            },
                            ...sum,
                          },
                        },
                      ],
                    },
                  ],
                },
              },
            ],
          },
        },
      ],
    },
  };
}

function spec(): Raw {
  return {
    format: 'mapping-spec',
    formatVersion: 7,
    id: 'donut',
    name: 'Donut',
    version: 1,
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [
          {
            id: 'donut',
            name: 'Donut',
            component: 'components/donut.json',
            fields: [
              { key: 'title', type: 'string' },
              {
                key: 'slices',
                type: 'table',
                columns: [{ key: 'value', type: 'number' }],
              },
              { key: 'scale', type: 'number' },
            ],
          },
        ],
      },
    ],
  };
}

function validate(comp: Raw) {
  return validateLibrary({
    specPath: SPEC_PATH,
    files: [
      { path: SPEC_PATH, text: JSON.stringify(spec()) },
      { path: 'components/donut.json', text: JSON.stringify(comp) },
    ],
  });
}

describe('validateLibrary with a $sum', () => {
  it('a valid $sum passes; the table and the type field its template reads count as used', () => {
    const report = validate(component());
    expect(report.errors).toEqual([]);
    const warnings = report.warnings.map((w) => w.message).join('\n');
    expect(warnings).not.toContain('field "slices"');
    expect(warnings).not.toContain('field "scale"');
    expect(report.errors.map((e) => e.code)).not.toContain('library.fieldUndeclared');
  });

  it('a field that is not a table is library.sumNotTable, at the $sum field', () => {
    const report = validate(component({ field: 'title' }));
    const found = report.errors.find((e) => e.code === 'library.sumNotTable');
    expect(found?.path).toBe(
      'template.children[0].template.children[0].sweepAngle.$mul[1].$div[1].$sum.field',
    );
    expect(found?.message).toBe(
      'the $sum adds the rows of "title", which is a string field of the type "donut", not a table',
    );
    expect(report.errors.map((e) => e.code)).not.toContain('library.joinNotTable');
    expect(report.errors.map((e) => e.code)).not.toContain('library.repeatNotTable');
  });

  it('a name the template reads that is neither a column nor a field is pointed out', () => {
    const report = validate(component({ template: { $field: 'nowhere' } }));
    expect(report.errors.map((e) => e.code)).toContain('library.repeatRowUnknownColumn');
  });
});
