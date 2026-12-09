// Library validator with `object` fields (stage #4557, OB5, decisions 12, 23 and 24): a dotted `$field` walks the
// object, a cited path must exist (warning), a field read only through a path is not unused, the `preview` is checked
// at every level of objects and tables, `repeat`, `image` and the `component` node accept paths, and the drawing proof
// draws `preview`, `examples` and the defaults with objects.
import { describe, expect, it } from 'vitest';
import { parseSpec } from '../../src/model';
import { validateLibrary, type LibraryIssue } from '../../src/model/library';
import { initialValues, loadLibrary } from '../../src/model/components/library';
import { defaultValues } from '../../src/model/libraryDrawing';
import { previewObject } from '../../src/model/libraryRows';
import type { SpecAnnotationType } from '../../src/model/spec';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC_PATH = 'obj.spec.json';

const text = (field: unknown, extra: Raw = {}): Raw => ({
  type: 'text',
  text: typeof field === 'string' ? { $field: field } : field,
  font: { size: 10, lineHeight: 12 },
  ...extra,
});

const column = (children: Raw[]): Raw => ({
  type: 'frame',
  layout: { type: 'column', gap: 2, padding: 4 },
  children,
});

function component(children: Raw[], over: Raw = {}): Raw {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'obj',
    name: 'Obj',
    size: { width: 200, height: 100 },
    minSize: { width: 120, height: 60 },
    template: column(children),
    ...over,
  };
}

const VARIANT: Raw = {
  key: 'variant',
  type: 'object',
  fields: [
    { key: 'label', type: 'string', default: 'Plain' },
    { key: 'url', type: 'string' },
    { key: 'count', type: 'number' },
    { key: 'inner', type: 'object', fields: [{ key: 'deep', type: 'string' }] },
    { key: 'chips', type: 'table', columns: [{ key: 'name', type: 'string' }] },
  ],
};

function spec(edit: (raw: Raw) => void = () => undefined): Raw {
  const raw: Raw = {
    format: 'mapping-spec',
    formatVersion: 35,
    id: 'obj',
    name: 'Obj',
    version: 1,
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [
          {
            id: 'obj',
            name: 'Obj',
            component: 'components/obj.json',
            fields: [{ key: 'title', type: 'string' }, VARIANT],
          },
          {
            id: 'inner',
            name: 'Inner',
            component: 'components/inner.json',
            fields: [VARIANT],
          },
        ],
      },
    ],
  };
  edit(raw);
  return raw;
}

const innerComponent = (): Raw =>
  component([text('variant.label')], { id: 'inner', name: 'Inner' });

function validate(comp: Raw, edit?: (raw: Raw) => void, level: 1 | 2 | 3 = 2) {
  return validateLibrary({
    specPath: SPEC_PATH,
    level,
    files: [
      { path: SPEC_PATH, text: JSON.stringify(spec(edit)) },
      { path: 'components/obj.json', text: JSON.stringify(comp) },
      { path: 'components/inner.json', text: JSON.stringify(innerComponent()) },
    ],
  });
}

const brief = (i: LibraryIssue) => [i.severity, i.file, i.path, i.message];
const unused = (warnings: readonly LibraryIssue[]) =>
  warnings
    .map((w) => /field "(\w+)" of the type "obj" is not used/.exec(w.message)?.[1])
    .filter((key) => key !== undefined);

describe('dotted paths in the template', () => {
  it('a path that exists passes, and an object read only as a path is not unused', () => {
    const report = validate(
      component([text('title'), text('variant.label'), text('variant.inner.deep')]),
    );
    expect(report.errors).toEqual([]);
    expect(unused(report.warnings)).toEqual([]);
  });

  it('an object nothing reads is unused, as any field', () => {
    const report = validate(component([text('title')]));
    expect(unused(report.warnings)).toEqual(['variant']);
  });

  it('an unknown path warns at the node, naming the path', () => {
    const report = validate(component([text('title'), text('variant.nope')]));
    expect(report.errors).toEqual([]);
    expect(report.warnings.map(brief)).toContainEqual([
      'warning',
      'components/obj.json',
      'template.children[1].text.$field',
      'the drawing reads "variant.nope", which is not a field of the type "obj"',
    ]);
  });

  it('a path through a field that is not an object is unknown too', () => {
    const report = validate(component([text('variant.label.more'), text('title.x')]));
    expect(report.warnings.map((w) => w.path)).toEqual([
      'template.children[0].text.$field',
      'template.children[1].text.$field',
    ]);
  });

  it('a root that does not exist keeps today error, not the path warning', () => {
    const report = validate(component([text('ghost.label')]));
    expect(report.errors.map((e) => e.message)).toEqual([
      'the drawing uses the field "ghost", which the type "obj" does not declare',
    ]);
    expect(report.warnings.some((w) => w.message.includes('ghost.label'))).toBe(false);
  });

  it('$has, $eq and a boolean $field walk objects', () => {
    const report = validate(
      component([
        text('title', { visible: { $has: 'variant.label' } }),
        text('title', { visible: { $eq: ['variant.inner.deep', 'x'] } }),
        text('title', { visible: { $field: 'variant.label' } }),
        text('title', { visible: { $has: 'variant.gone' } }),
      ]),
    );
    expect(report.errors).toEqual([]);
    expect(report.warnings.map((w) => w.message)).toContain(
      'the drawing reads "variant.gone", which is not a field of the type "obj"',
    );
    expect(report.warnings).toHaveLength(1);
  });

  it('a component with no dotted path gives exactly the issues it gave before', () => {
    const report = validate(component([text('title'), text('variant')]));
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    const missing = validate(component([text('title'), text('nowhere')]));
    expect(missing.errors.map((e) => e.message)).toEqual([
      'the drawing uses the field "nowhere", which the type "obj" does not declare',
    ]);
  });
});

describe('repeat, rows and image over a path', () => {
  const chips = (extra: Raw = {}): Raw => ({
    type: 'repeat',
    field: 'variant.chips',
    gap: 2,
    template: column([text('name')]),
    ...extra,
  });

  it('a repeat may name a table inside an object', () => {
    const report = validate(component([text('title'), chips()]));
    expect(report.errors).toEqual([]);
    expect(unused(report.warnings)).toEqual([]);
  });

  it('a repeat over an object path that is not a table is repeatNotTable', () => {
    const report = validate(
      component([text('title'), chips({ field: 'variant.label' })]),
    );
    expect(report.errors.map(brief)).toContainEqual([
      'error',
      'components/obj.json',
      'template.children[1].field',
      'the repeat repeats the rows of "variant.label", which is a string field of the type "obj", not a table',
    ]);
  });

  it('an image src may be a dotted path to a string field, not to another type', () => {
    const image = (path: string): Raw => ({
      type: 'image',
      src: { $field: path },
      width: 20,
      height: 20,
    });
    const ok = validate(component([text('title'), image('variant.url')]));
    expect(ok.errors).toEqual([]);
    const bad = validate(component([text('title'), image('variant.count')]));
    expect(bad.errors.map((e) => e.message)).toEqual([
      'the image src reads "variant.count", which is a number field of the type "obj", not string',
    ]);
  });
});

describe('the component node with objects', () => {
  const node = (values: Raw): Raw => ({
    type: 'component',
    id: 'inner',
    width: 100,
    height: 40,
    values,
  });

  it('feeds an inner object field with { $field: <object path> }', () => {
    const ok = validate(
      component([text('title'), node({ variant: { $field: 'variant' } })]),
    );
    expect(ok.errors).toEqual([]);
  });

  it('feeds it from an object inside an object', () => {
    const report = validate(
      component([node({ variant: { $field: 'variant.inner' } })]),
      (raw) => {
        const outer = (raw.layers[0].annotationTypes as Raw[])[0] as Raw;
        outer.fields.push({
          key: 'wrap',
          type: 'object',
          fields: [VARIANT],
        });
      },
    );
    // `variant.inner` is an object field, but not the shape the inner type wants: the check is by kind only.
    expect(report.errors).toEqual([]);
  });

  it('refuses a path that is not an object, and a literal', () => {
    const bad = validate(component([node({ variant: { $field: 'title' } })]));
    expect(bad.errors.map(brief)).toContainEqual([
      'error',
      'components/obj.json',
      'template.children[0].values.variant',
      'the object field "variant" only accepts { "$field": … } of an object field',
    ]);
    const literal = validate(component([node({ variant: 'x' })]));
    expect(literal.errors.map((e) => e.path)).toContain(
      'template.children[0].values.variant',
    );
  });
});

describe('preview with objects', () => {
  const previewOf = (preview: Raw) =>
    validate(component([text('title'), text('variant.label')], { preview }));

  it('an object preview with tables inside passes', () => {
    const report = previewOf({
      title: 'T',
      variant: { label: 'A', url: 'x.png', inner: { deep: 'd' }, chips: [{ name: 'a' }] },
    });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it('a preview that is not an object is reported at the path', () => {
    const report = previewOf({ variant: 'x' });
    expect(report.warnings.map(brief)).toEqual([
      [
        'warning',
        'components/obj.json',
        'preview.variant',
        '"variant" is an object field of the type "obj"; its preview must be an object',
      ],
    ]);
  });

  it('an unknown inner key is reported at every level, with the full path', () => {
    const report = previewOf({
      variant: { nope: 1, inner: { gone: 'x' }, chips: [{ name: 'a', zzz: 'b' }] },
    });
    expect(report.warnings.map((w) => [w.path, w.message])).toEqual([
      [
        'preview.variant.nope',
        '"nope" is not a field of the object "variant" of the type "obj"',
      ],
      [
        'preview.variant.inner.gone',
        '"gone" is not a field of the object "variant.inner" of the type "obj"',
      ],
      [
        'preview.variant.chips[0].zzz',
        '"zzz" is not a column of the table "variant.chips" of the type "obj"',
      ],
    ]);
  });
});

describe('previewObject, by itself', () => {
  it('walks objects and tables at every level, with the full path', () => {
    const found: [string, string][] = [];
    const type = spec().layers[0].annotationTypes[0] as SpecAnnotationType;
    const sink = {
      error: () => undefined,
      warning: (_file: string, path: string, code: string) => found.push([path, code]),
    };
    previewObject(
      type,
      VARIANT as never,
      'variant',
      { nope: 1, inner: { gone: 'x' }, chips: [{ name: 'a', zzz: 'b' }] },
      'preview.variant',
      'components/obj.json',
      sink,
    );
    previewObject(type, VARIANT as never, 'variant', 'x', 'preview.variant', 'f', sink);
    expect(found).toEqual([
      ['preview.variant.nope', 'library.previewObjectKeyUnknown'],
      ['preview.variant.inner.gone', 'library.previewObjectKeyUnknown'],
      ['preview.variant.chips[0].zzz', 'library.previewColumnUnknown'],
      ['preview.variant', 'library.previewObjectNotObject'],
    ]);
  });
});

describe('defaults and the drawing proof', () => {
  it('defaultValues builds the object from the inner defaults, null for none', () => {
    const type = spec().layers[0].annotationTypes[0] as SpecAnnotationType;
    expect(defaultValues(type)).toEqual({
      title: null,
      variant: {
        label: 'Plain',
        url: null,
        count: null,
        inner: { deep: null },
        chips: null,
      },
    });
  });

  const wide = (label: string): Raw => ({
    font: { size: 20, lineHeight: 24 },
    text: { $field: 'variant.label' },
    type: 'text',
    name: label,
  });
  const drawn = (comp: Raw, edit?: (raw: Raw) => void) =>
    validate(comp, edit, 3).warnings.filter((w) =>
      w.message.includes('larger than the box'),
    );

  const tiny = (over: Raw = {}): Raw =>
    component([wide('w')], {
      size: { width: 40, height: 40 },
      minSize: undefined,
      ...over,
    });

  const long = 'Hello wide world of text';

  it('draws the defaults of an object', () => {
    const found = drawn(tiny(), (raw) => {
      raw.layers[0].annotationTypes[0].fields[1].fields[0].default = long;
    });
    expect(found.map((w) => w.message)).toEqual([
      expect.stringContaining('the default values'),
    ]);
  });

  it('draws the preview with an object', () => {
    const found = drawn(tiny({ preview: { variant: { label: long } } }));
    expect(found.map((w) => w.message)).toEqual([expect.stringContaining('the preview')]);
  });

  it('draws an example with an object', () => {
    const found = drawn(tiny(), (raw) => {
      raw.layers[0].annotationTypes[0].examples = [
        { name: 'E', values: { variant: { label: long } } },
      ];
    });
    expect(found.map((w) => w.message)).toContainEqual(expect.stringContaining('"E"'));
  });
});

describe('review findings (OB5)', () => {
  const rowsField = (columns: Raw[]): Raw => ({ key: 'rows', type: 'table', columns });
  const withRows =
    (columns: Raw[], more: Raw[] = []) =>
    (raw: Raw) => {
      const outer = (raw.layers[0].annotationTypes as Raw[])[0] as Raw;
      outer.fields.push(rowsField(columns), ...more);
    };
  const feed = (column: string): Raw => ({
    type: 'repeat',
    field: 'rows',
    gap: 2,
    template: column_([
      {
        type: 'component',
        id: 'inner',
        width: 100,
        height: 40,
        values: { variant: { $field: column } },
      },
    ]),
  });
  function column_(children: Raw[]): Raw {
    return column(children);
  }

  it('an object field is not fed from a string row column, but is from an object column', () => {
    const columns = [
      { key: 'v', type: 'string' },
      {
        key: 'o',
        type: 'object',
        fields: [{ key: 'label', type: 'string' }],
      },
    ];
    const bad = validate(component([text('title'), feed('v')]), withRows(columns));
    expect(bad.errors.map((e) => e.path)).toContain(
      'template.children[1].template.children[0].values.variant',
    );
    const ok = validate(component([text('title'), feed('o')]), withRows(columns));
    expect(ok.errors).toEqual([]);
  });

  it('a dotted name whose root is shadowed by an object row column is not an unknown path', () => {
    const report = validate(
      component([
        text('title'),
        {
          type: 'repeat',
          field: 'rows',
          gap: 2,
          template: column_([text('price.amount')]),
        },
      ]),
      withRows(
        [{ key: 'price', type: 'object', fields: [{ key: 'amount', type: 'string' }] }],
        [{ key: 'price', type: 'table', columns: [{ key: 'amount', type: 'string' }] }],
      ),
    );
    expect(report.warnings.filter((w) => w.message.includes('price.amount'))).toEqual([]);
  });

  it('a new instance starts an object with the inner defaults, the preview still wins', () => {
    const fixed = spec((raw) => {
      const variant = raw.layers[0].annotationTypes[0].fields[1];
      variant.fields[0].default = 'Plain';
    });
    const load = (comp: Raw) =>
      loadLibrary([
        { path: SPEC_PATH, text: JSON.stringify(fixed) },
        { path: 'components/obj.json', text: JSON.stringify(comp) },
        { path: 'components/inner.json', text: JSON.stringify(innerComponent()) },
      ]).types.find((t) => t.id === 'obj')!;
    const plain = initialValues(load(component([text('title')])));
    expect(plain.variant).toMatchObject({ label: 'Plain', url: null });
    const previewed = initialValues(
      load(component([text('title')], { preview: { variant: { label: 'P' } } })),
    );
    expect(previewed.variant).toEqual({ label: 'P' });
  });
});

describe('a migration that cites an inner field of an object', () => {
  const previous = (() => {
    const parsed = parseSpec(structuredClone(spec()));
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    return parsed.spec;
  })();
  const next = (from: string): Raw => {
    const raw = structuredClone(spec());
    raw.version = 2;
    raw.layers[0].annotationTypes[0].fields[1].fields[1].key = 'link';
    raw.migrations = [
      {
        from: 1,
        to: 2,
        steps: [{ op: 'rename-field', type: 'obj', from, to: 'variant.link' }],
      },
    ];
    return raw;
  };
  const run = (raw: Raw) =>
    validateLibrary({
      specPath: SPEC_PATH,
      previous,
      files: [
        { path: SPEC_PATH, text: JSON.stringify(raw) },
        { path: 'components/obj.json', text: JSON.stringify(component([text('title')])) },
        { path: 'components/inner.json', text: JSON.stringify(innerComponent()) },
      ],
    });
  const notInVersion = (raw: Raw) =>
    run(raw)
      .warnings.filter((w) => w.message.includes('did not exist in version'))
      .map((w) => w.message);

  it('a dotted path that existed in the previous version is not warned about', () => {
    expect(notInVersion(next('variant.url'))).toEqual([]);
    expect(notInVersion(next('variant.inner.deep'))).toEqual([]);
    expect(notInVersion(next('variant.chips.name'))).toEqual([]);
  });

  it('a dotted path that did not exist is warned about, naming the path', () => {
    expect(notInVersion(next('variant.nope'))).toEqual([
      'the field "variant.nope" of the type "obj" did not exist in version 1',
    ]);
  });
});
