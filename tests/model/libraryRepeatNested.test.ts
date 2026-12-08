// Library validator with a `repeat` inside a `repeat` (stage #4119, NT6, decision 23): the cited field is a `table`
// column of an enclosing row or a `table` field of the type, the nested row drawing reads the innermost table, the
// enclosing ones or the type, `fieldUnused` counts a field read at any depth, and the preview is checked at every level.
import { describe, expect, it } from 'vitest';
import { validateLibrary, type LibraryIssue } from '../../src/model/library';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC_PATH = 'var.spec.json';

const text = (field: string, extra: Raw = {}): Raw => ({
  type: 'text',
  text: { $field: field },
  font: { size: 10, lineHeight: 12 },
  ...extra,
});

const row = (children: Raw[]): Raw => ({
  type: 'frame',
  layout: { type: 'row', gap: 4 },
  children,
});

/** Path of the inner `repeat` in the default component (`variations` → `options`). */
const INNER = 'template.children[1].template.children[1]';

function component(inner: Raw = {}, over: Raw = {}, outerTemplate?: Raw[]): Raw {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'var',
    name: 'Var',
    size: { width: 200, height: 100 },
    minSize: { width: 120, height: 60 },
    preview: {
      title: 'T',
      variations: [
        {
          section: 'Color',
          options: [{ value: 'Black', state: 'on' }, { value: 'White' }],
        },
        { section: 'Size', options: [{ value: 'M' }] },
      ],
    },
    template: {
      type: 'frame',
      layout: { type: 'column', gap: 4, padding: 8 },
      children: [
        text('title'),
        {
          type: 'repeat',
          field: 'variations',
          gap: 2,
          template: row(
            outerTemplate ?? [
              text('section', { width: 'hug' }),
              {
                type: 'repeat',
                field: 'options',
                direction: 'row',
                gap: 2,
                template: row([text('value'), text('state')]),
                ...inner,
              },
            ],
          ),
        },
      ],
    },
    ...over,
  };
}

function spec(edit: (raw: Raw) => void = () => undefined): Raw {
  const raw: Raw = {
    format: 'mapping-spec',
    formatVersion: 34,
    id: 'var',
    name: 'Var',
    version: 1,
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [
          {
            id: 'picker',
            name: 'Picker',
            component: 'components/var.json',
            fields: [
              { key: 'title', type: 'string' },
              { key: 'color', type: 'string' },
              { key: 'label', type: 'string' },
              {
                key: 'variations',
                type: 'table',
                columns: [
                  { key: 'section', type: 'string' },
                  {
                    key: 'options',
                    type: 'table',
                    columns: [
                      { key: 'value', type: 'string' },
                      { key: 'state', type: 'string' },
                      { key: 'icon', type: 'string' },
                      { key: 'size', type: 'number' },
                      {
                        key: 'extras',
                        type: 'table',
                        columns: [{ key: 'note', type: 'string' }],
                      },
                    ],
                  },
                ],
              },
              {
                key: 'groups',
                type: 'table',
                columns: [{ key: 'name', type: 'string' }],
              },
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
      { path: 'components/var.json', text: JSON.stringify(comp) },
    ],
  });
}

const brief = (i: LibraryIssue) => [i.severity, i.file, i.path, i.message];
const unused = (warnings: readonly LibraryIssue[]) =>
  warnings
    .map((w) => /field "(\w+)" of the type "picker" is not used/.exec(w.message)?.[1])
    .filter((key) => key !== undefined);

describe('validateLibrary with a repeat inside a repeat', () => {
  it('a valid nested repeat passes; the columns never warn as unused, a field the drawing does not read does', () => {
    const report = validate(component());
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(unused(report.warnings)).toEqual(['color', 'label', 'groups']);
  });

  it('an inner repeat whose field is a string column is repeatNotTable, at its path', () => {
    const report = validate(component({ field: 'section' }));
    expect(report.errors.map(brief)).toContainEqual([
      'error',
      'components/var.json',
      `${INNER}.field`,
      'the repeat repeats the rows of "section", which is a string field of the type "picker", not a table',
    ]);
  });

  it('an inner repeat whose field is nowhere is repeatNotTable too (nothing else points it out)', () => {
    const report = validate(component({ field: 'nowhere' }));
    expect(report.errors.map(brief)).toContainEqual([
      'error',
      'components/var.json',
      `${INNER}.field`,
      'the repeat repeats the rows of "nowhere", which is a nonexistent field of the type "picker", not a table',
    ]);
  });

  it('an inner repeat may read a top-level table (which counts as used) and a field of the type that is not a table is an error', () => {
    const top = validate(
      component({
        field: 'groups',
        template: row([text('name')]),
      }),
    );
    expect(top.errors).toEqual([]);
    expect(unused(top.warnings)).not.toContain('groups');
    const bad = validate(component({ field: 'title' }));
    expect(bad.errors.map(brief)).toContainEqual([
      'error',
      'components/var.json',
      `${INNER}.field`,
      'the repeat repeats the rows of "title", which is a string field of the type "picker", not a table',
    ]);
  });

  it('a key cited in the nested row that is no column of the table, of an enclosing table or field of the type names the table path', () => {
    const report = validate(
      component({ template: row([text('value'), text('gone', { name: 'x' })]) }),
    );
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        'components/var.json',
        `${INNER}.template.children[1].text.$field`,
        'the row drawing uses "gone", which is neither a column of the table "variations.options" nor a field of the type "picker"',
      ],
    ]);
  });

  it('the nested row reads the outer row (section) and the type (title); a field read only at depth 2 is not unused', () => {
    const report = validate(
      component({ template: row([text('value'), text('section'), text('label')]) }),
    );
    expect(report.errors).toEqual([]);
    expect(unused(report.warnings)).toEqual(['color', 'groups']);
  });

  it('at level 3 and 4 the same checks run, with the whole table path', () => {
    const level3 = (col: string) =>
      component({
        template: row([
          text('value'),
          {
            type: 'repeat',
            field: 'extras',
            template: row([text(col), text('section'), text('label')]),
          },
        ]),
      });
    expect(validate(level3('note')).errors).toEqual([]);
    expect(unused(validate(level3('note')).warnings)).toEqual(['color', 'groups']);
    const report = validate(level3('missing'));
    expect(report.errors.map((e) => e.message)).toEqual([
      'the row drawing uses "missing", which is neither a column of the table "variations.options.extras" nor a field of the type "picker"',
    ]);
    // The fourth level: a repeat inside the extras repeat that names a column of an enclosing row, which is not a table.
    const level4 = component({
      template: row([
        {
          type: 'repeat',
          field: 'extras',
          template: row([
            { type: 'repeat', field: 'note', template: row([text('note')]) },
          ]),
        },
      ]),
    });
    expect(validate(level4).errors.map((e) => [e.path, e.message])).toEqual([
      [
        `${INNER}.template.children[0].template.children[0].field`,
        'the repeat repeats the rows of "note", which is a string field of the type "picker", not a table',
      ],
    ]);
  });

  it('a field read only at depth 3 is not reported as unused', () => {
    const report = validate(
      component({
        template: row([
          {
            type: 'repeat',
            field: 'extras',
            template: row([text('note'), text('label')]),
          },
        ]),
      }),
    );
    expect(report.errors).toEqual([]);
    expect(unused(report.warnings)).not.toContain('label');
  });

  it('$rows counts a table column of the row; a type field that is not a table is an error', () => {
    const ok = validate(
      component({}, {}, [
        text('section'),
        { type: 'text', text: { $rows: 'options' }, font: { size: 10, lineHeight: 12 } },
        {
          type: 'repeat',
          field: 'options',
          template: row([
            {
              type: 'text',
              text: { $rows: 'extras' },
              font: { size: 10, lineHeight: 12 },
            },
          ]),
        },
      ]),
    );
    expect(ok.errors).toEqual([]);
    const bad = validate(
      component({}, {}, [
        {
          type: 'repeat',
          field: 'options',
          template: row([
            {
              type: 'text',
              text: { $rows: 'title' },
              font: { size: 10, lineHeight: 12 },
            },
          ]),
        },
      ]),
    );
    expect(bad.errors.map((e) => e.message)).toEqual([
      '$rows counts the rows of "title", which is a string field of the type "picker", not a table',
    ]);
  });

  it('the src of an image in the nested row reads a string column of the nearest row; another type is an error', () => {
    const image = (key: string): Raw =>
      component({
        template: row([{ type: 'image', src: { $field: key }, width: 8, height: 8 }]),
      });
    expect(validate(image('icon')).errors).toEqual([]);
    expect(validate(image('size')).errors.map(brief)).toEqual([
      [
        'error',
        'components/var.json',
        `${INNER}.template.children[0].src.$field`,
        'the image src reads the column "size" of the table "variations.options" of the type "picker", which is number, not string',
      ],
    ]);
  });

  it('an image value of a nested row that names a missing package image warns at the whole path', () => {
    const comp = component(
      {
        template: row([{ type: 'image', src: { $field: 'icon' }, width: 8, height: 8 }]),
      },
      {
        preview: {
          title: 'T',
          variations: [
            { section: 'A', options: [{ value: 'x' }, { icon: 'images/none.png' }] },
          ],
        },
      },
    );
    const report = validate(comp);
    expect(
      report.warnings
        .filter((w) => w.code === 'library.imageValueMissing')
        .map((w) => [w.path, w.message]),
    ).toEqual([
      [
        'preview.variations[0].options[1].icon',
        'package image not found: images/none.png',
      ],
    ]);
  });

  it('the preview is checked at every level, with the whole path', () => {
    const report = validate(
      component(
        {},
        {
          preview: {
            title: 'T',
            variations: [
              { section: 'A', options: [{ value: 'x', colour: 'y' }], extra: 'z' },
              { section: 'B', options: 'not a list' },
              {
                section: 'C',
                options: [{ value: 'x', extras: [{ note: 'n', other: 1 }] }],
              },
            ],
          },
        },
      ),
    );
    expect(report.errors).toEqual([]);
    expect(
      report.warnings.filter((w) => w.path.startsWith('preview')).map(brief),
    ).toEqual([
      [
        'warning',
        'components/var.json',
        'preview.variations[0].options[0].colour',
        '"colour" is not a column of the table "variations.options" of the type "picker"',
      ],
      [
        'warning',
        'components/var.json',
        'preview.variations[0].extra',
        '"extra" is not a column of the table "variations" of the type "picker"',
      ],
      [
        'warning',
        'components/var.json',
        'preview.variations[1].options',
        '"variations.options" is a table of the type "picker"; its preview must be a list of rows',
      ],
      [
        'warning',
        'components/var.json',
        'preview.variations[2].options[0].extras[0].other',
        '"other" is not a column of the table "variations.options.extras" of the type "picker"',
      ],
    ]);
  });

  it('the drawing proof draws the nested preview with no warning of its own', () => {
    const report = validate(component());
    expect(report.warnings.filter((w) => w.path.startsWith('preview'))).toEqual([]);
    expect(report.errors).toEqual([]);
  });
});
