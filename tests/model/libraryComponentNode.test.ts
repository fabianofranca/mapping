// CC1: level 2 of the `component` node — the inner type exists, has a component without slot or
// `screen`, its `values` match its fields, and the nodes do not form a cycle. Each error is at the
// node's `id` (type-level problems and cycles) or at `values.<key>` (key-level problems; the
// missing required field is at `values`, where it should be given).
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

function component(id: string, children: Raw[], over: Raw = {}): Raw {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size: { width: 200, height: 100 },
    template: { type: 'frame', layout: { type: 'column' }, children },
    ...over,
  };
}

const node = (id: string, extra: Raw = {}): Raw => ({ type: 'component', id, ...extra });

interface Setup {
  /** Children of the outer component. */
  readonly outer: Raw[];
  /** Extra types: id → { fields, component (JSON or null for none) }. */
  readonly types?: Record<string, { fields?: Raw[]; component: Raw | null }>;
  /** The outer type's fields (default: `OUTER_FIELDS`). */
  readonly outerFields?: Raw[];
}

const INNER_FIELDS: Raw[] = [
  { key: 'label', type: 'string', required: true },
  { key: 'tone', type: 'enum', options: ['calm', 'loud'] },
  { key: 'rows', type: 'table', columns: [{ key: 'k', type: 'string' }] },
  { key: 'link', type: 'ref', accepts: { free: true } },
  { key: 'count', type: 'number' },
];

const INNER = (): Raw =>
  component('inner', [
    text('label'),
    text('tone'),
    text('count'),
    { type: 'repeat', field: 'rows', template: { type: 'frame', children: [text('k')] } },
    text('link'),
  ]);

const OUTER_FIELDS: Raw[] = [
  { key: 'title', type: 'string' },
  { key: 'n', type: 'number' },
  { key: 'items', type: 'table', columns: [{ key: 'k', type: 'string' }] },
  { key: 'unused', type: 'string' },
];

function build(setup: Setup) {
  const types: Record<string, { fields?: Raw[]; component: Raw | null }> = {
    inner: { fields: INNER_FIELDS, component: INNER() },
    bare: { component: null },
    slotty: {
      component: component('slotty', [{ type: 'slot', id: 'content' }]),
    },
    screeny: { component: component('screeny', [text('x')], { screen: {} }) },
    ...setup.types,
  };
  const files: { path: string; text: string }[] = [];
  const annotationTypes: Raw[] = [
    {
      id: 'outer',
      name: 'Outer',
      component: OUTER,
      fields: setup.outerFields ?? OUTER_FIELDS,
    },
  ];
  for (const [id, def] of Object.entries(types)) {
    annotationTypes.push({
      id,
      name: id,
      ...(def.component === null ? {} : { component: `components/${id}.json` }),
      fields: def.fields ?? [{ key: 'x', type: 'string' }],
    });
    if (def.component !== null)
      files.push({
        path: `components/${id}.json`,
        text: JSON.stringify(def.component),
      });
  }
  const spec = {
    format: 'mapping-spec',
    formatVersion: 15,
    id: 'lib',
    tokens: {
      modes: ['light', 'dark'],
      values: { primary: { light: '#1a73e8', dark: '#8ab4f8' }, 'space-md': 8 },
    },
    name: 'Lib',
    version: 1,
    layers: [{ id: 'l', name: 'L', color: '#112233', annotationTypes }],
  };
  files.push({ path: SPEC_PATH, text: JSON.stringify(spec) });
  files.push({
    path: OUTER,
    text: JSON.stringify(component('outer', setup.outer)),
  });
  return validateLibrary({ specPath: SPEC_PATH, files });
}

const brief = (i: LibraryIssue) => [i.file, i.path, i.message];
const errorsAt = (report: ReturnType<typeof build>, file = OUTER) =>
  report.errors.filter((e) => e.file === file).map(brief);

const AT = 'template.children[0]';
const GOOD_VALUES = { label: 'Hi' };

describe('component node: level 2', () => {
  it('a valid node passes with no error', () => {
    const report = build({
      outer: [
        node('inner', {
          values: {
            label: { $field: 'title' },
            tone: 'calm',
            count: { $field: 'n' },
            rows: { $field: 'items' },
          },
        }),
      ],
    });
    expect(report.errors).toEqual([]);
  });

  it('a type that does not exist, at the id', () => {
    expect(errorsAt(build({ outer: [node('nope')] }))).toEqual([
      [OUTER, `${AT}.id`, 'the type "nope" does not exist in the specialization'],
    ]);
  });

  it('a type without a component, at the id', () => {
    expect(errorsAt(build({ outer: [node('bare')] }))).toEqual([
      [OUTER, `${AT}.id`, 'the type "bare" has no component'],
    ]);
  });

  it('an inner component with a slot, at the id', () => {
    expect(errorsAt(build({ outer: [node('slotty')] }))).toEqual([
      [
        OUTER,
        `${AT}.id`,
        'the component of the type "slotty" has a slot and cannot be drawn by a component node',
      ],
    ]);
  });

  it('an inner component that draws in screen pixels, at the id', () => {
    expect(errorsAt(build({ outer: [node('screeny')] }))).toEqual([
      [
        OUTER,
        `${AT}.id`,
        'the component of the type "screeny" draws in screen pixels and cannot be drawn by a component node',
      ],
    ]);
  });

  it('a key that is not a field of the inner type, at values.<key>', () => {
    const report = build({
      outer: [node('inner', { values: { ...GOOD_VALUES, ghost: 1 } })],
    });
    expect(errorsAt(report)).toEqual([
      [OUTER, `${AT}.values.ghost`, 'the type "inner" has no field "ghost"'],
    ]);
  });

  it('a required field missing from values, at values', () => {
    expect(errorsAt(build({ outer: [node('inner', { values: {} })] }))).toEqual([
      [OUTER, `${AT}.values`, 'required field missing in values: label'],
    ]);
    expect(errorsAt(build({ outer: [node('inner')] }))).toEqual([
      [OUTER, `${AT}.values`, 'required field missing in values: label'],
    ]);
  });

  it('an enum literal outside the options, at values.<key>', () => {
    const report = build({
      outer: [node('inner', { values: { ...GOOD_VALUES, tone: 'wild' } })],
    });
    expect(errorsAt(report)).toEqual([
      [OUTER, `${AT}.values.tone`, '"wild" is not an option of the field "tone"'],
    ]);
  });

  it('a table field accepts only a $field of a table field of the outer type', () => {
    const message =
      'the table field "rows" only accepts { "$field": … } of a table field';
    for (const rows of [
      'literal',
      { $field: 'title' },
      { $field: 'missing' },
      { $field: 'items', default: 'x' },
    ]) {
      const report = build({
        outer: [node('inner', { values: { ...GOOD_VALUES, rows } })],
      });
      expect(errorsAt(report).filter((e) => e[2] === message)).toEqual([
        [OUTER, `${AT}.values.rows`, message],
      ]);
    }
  });

  it('a ref field cannot be given, at values.<key>', () => {
    const report = build({
      outer: [node('inner', { values: { ...GOOD_VALUES, link: 'x' } })],
    });
    expect(errorsAt(report)).toEqual([
      [OUTER, `${AT}.values.link`, 'the ref field "link" cannot be given in values'],
    ]);
  });

  it('works inside a repeat template and a slot fallback, with the real path', () => {
    const report = build({
      outer: [
        {
          type: 'repeat',
          field: 'items',
          template: { type: 'frame', children: [node('nope')] },
        },
      ],
    });
    expect(errorsAt(report)).toEqual([
      [
        OUTER,
        `${AT}.template.children[0].id`,
        'the type "nope" does not exist in the specialization',
      ],
    ]);
  });
});

describe('component node: review fixes', () => {
  it('a required ref field is not demanded in values (and cannot be given)', () => {
    const types = {
      inner: {
        fields: [
          { key: 'label', type: 'string' },
          { key: 'parent', type: 'ref', accepts: { free: true }, required: true },
        ],
        component: component('inner', [text('label'), text('parent')]),
      },
    };
    expect(build({ outer: [node('inner')], types }).errors).toEqual([]);
    expect(
      errorsAt(build({ outer: [node('inner', { values: { parent: 'x' } })], types })),
    ).toEqual([
      [OUTER, `${AT}.values.parent`, 'the ref field "parent" cannot be given in values'],
    ]);
  });

  it('a key such as constructor is not treated as given or as a field', () => {
    const types = {
      inner: {
        fields: [{ key: 'constructor', type: 'string', required: true }],
        component: component('inner', [text('constructor')]),
      },
    };
    expect(errorsAt(build({ outer: [node('inner')], types }))).toEqual([
      [OUTER, `${AT}.values`, 'required field missing in values: constructor'],
    ]);
    expect(
      build({ outer: [node('inner', { values: { constructor: 'x' } })], types }).errors,
    ).toEqual([]);
  });

  it('a token of any kind is accepted in values; an unknown token is not', () => {
    const ok = build({
      outer: [
        node('inner', {
          values: { label: { $token: 'space-md' }, tone: { $token: 'primary' } },
        }),
      ],
    });
    expect(errorsAt(ok).filter((e) => /token/.test(e[2] ?? ''))).toEqual([]);
    const missing = build({
      outer: [node('inner', { values: { label: { $token: 'ghost' } } })],
    });
    expect(errorsAt(missing)).toEqual([
      [
        OUTER,
        `${AT}.values.label`,
        'the token "ghost" does not exist in the specialization tokens',
      ],
    ]);
  });

  it('a root-cause type error is the only error, whatever the values say', () => {
    const values = { a: 1, b: 2 };
    expect(errorsAt(build({ outer: [node('bare', { values })] }))).toEqual([
      [OUTER, `${AT}.id`, 'the type "bare" has no component'],
    ]);
    expect(errorsAt(build({ outer: [node('nope', { values })] }))).toHaveLength(1);
    expect(errorsAt(build({ outer: [node('slotty', { values })] }))).toHaveLength(1);
    expect(errorsAt(build({ outer: [node('screeny', { values })] }))).toHaveLength(1);
  });
});

describe('component node: cycles', () => {
  const pack = (edges: Record<string, string[]>) => {
    const types: Record<string, { fields?: Raw[]; component: Raw | null }> = {};
    for (const [id, to] of Object.entries(edges))
      if (id !== 'outer')
        types[id] = {
          component: component(
            id,
            to.map((t) => node(t)),
          ),
        };
    return build({ outer: (edges.outer ?? []).map((t) => node(t)), types });
  };
  const cycleErrors = (report: ReturnType<typeof build>) =>
    report.errors.filter((e) => e.message.startsWith('component cycle')).map(brief);

  it('a two-step cycle is reported once, at the node of the first type', () => {
    expect(cycleErrors(pack({ outer: ['a'], a: ['b'], b: ['a'] }))).toEqual([
      ['components/a.json', `${AT}.id`, 'component cycle: a → b → a'],
    ]);
  });

  it('a three-step cycle', () => {
    expect(cycleErrors(pack({ outer: [], a: ['b'], b: ['c'], c: ['a'] }))).toEqual([
      ['components/a.json', `${AT}.id`, 'component cycle: a → b → c → a'],
    ]);
  });

  it('a type that nests itself', () => {
    expect(cycleErrors(pack({ outer: [], a: ['a'] }))).toEqual([
      ['components/a.json', `${AT}.id`, 'component cycle: a → a'],
    ]);
  });

  it('an acyclic nesting passes', () => {
    expect(pack({ outer: ['a', 'b'], a: ['b'], b: [] }).errors).toEqual([]);
  });
});

describe('component node: fields of the outer type', () => {
  const warningsOf = (report: ReturnType<typeof build>, key: string) =>
    report.warnings.filter((w) =>
      w.message.includes(`field "${key}" of the type "outer"`),
    );

  it('a field cited only in values or only in provide is used', () => {
    const report = build({
      outer: [
        node('inner', {
          values: { label: { $field: 'title' } },
          provide: { size: { $field: 'n' } },
        }),
      ],
    });
    expect(warningsOf(report, 'title')).toEqual([]);
    expect(warningsOf(report, 'n')).toEqual([]);
    expect(warningsOf(report, 'unused')).toHaveLength(1);
  });

  it('an undeclared outer field in values is fieldUndeclared', () => {
    const report = build({
      outer: [node('inner', { values: { label: { $field: 'ghost' } } })],
    });
    expect(errorsAt(report)).toEqual([
      [
        OUTER,
        `${AT}.values.label.$field`,
        'the drawing uses the field "ghost", which the type "outer" does not declare',
      ],
    ]);
  });
});

// Instance swap (stage #3132, IS1): the `id` is an expression and every candidate is checked.
describe('component node: instance swap, level 2', () => {
  const swapFields = [
    ...OUTER_FIELDS,
    { key: 'kind', type: 'enum', options: ['a', 'b'] },
  ];
  const typeA = { fields: [{ key: 'label', type: 'string', required: true }] };
  const typeB = { fields: [{ key: 'size', type: 'number' }] };
  const swapTypes = {
    a: { ...typeA, component: component('a', [text('label')]) },
    b: { ...typeB, component: component('b', [text('size')]) },
  };
  const bySwitch = (cases: Raw, extra: Raw = {}): Raw =>
    node('', {
      id: { $switch: 'kind', cases },
      values: { label: 'L', size: 3 },
      ...extra,
    });
  const swap = (swapNode: Raw, types: Setup['types'] = {}, outerFields = swapFields) =>
    build({ outer: [swapNode], outerFields, types: { ...swapTypes, ...types } });

  it('a $switch with literal results, checked for each candidate, passes', () => {
    expect(swap(bySwitch({ a: 'a', b: 'b' })).errors).toEqual([]);
  });

  it('a $field of an enum field draws its options', () => {
    const report = swap(node('', { id: { $field: 'kind' }, values: { label: 'L' } }));
    expect(errorsAt(report)).toEqual([]);
  });

  it('an option of the enum that names no type is an error at the id, with the type id', () => {
    const fields = [
      ...OUTER_FIELDS,
      { key: 'kind', type: 'enum', options: ['a', 'ghost'] },
    ];
    const report = swap(
      node('', { id: { $field: 'kind' }, values: { label: 'L' } }),
      {},
      fields,
    );
    expect(errorsAt(report)).toEqual([
      [OUTER, `${AT}.id`, 'the type "ghost" does not exist in the specialization'],
    ]);
  });

  it('each candidate gets the errors of a literal id, at the id', () => {
    const report = swap(bySwitch({ a: 'a', b: 'nope', c: 'bare', d: 'slotty' }), {});
    expect(errorsAt(report)).toEqual([
      [OUTER, `${AT}.id`, 'the type "nope" does not exist in the specialization'],
      [OUTER, `${AT}.id`, 'the type "bare" has no component'],
      [
        OUTER,
        `${AT}.id`,
        'the component of the type "slotty" has a slot and cannot be drawn by a component node',
      ],
    ]);
  });

  it('a candidate that nests the outer type is a cycle, at the id', () => {
    const report = swap(bySwitch({ a: 'a', b: 'b' }), {
      b: { ...typeB, component: component('b', [node('outer')]) },
    });
    expect(errorsAt(report, 'components/b.json')).toEqual([
      ['components/b.json', `${AT}.id`, 'component cycle: b → outer → b'],
    ]);
  });

  it('a cycle that starts at a swap node is reported at that node, once', () => {
    const report = swap(bySwitch({ a: 'a', z: 'z' }), {
      z: { ...typeB, component: component('z', [node('outer')]) },
    });
    expect(
      errorsAt(report, OUTER).filter(([, , message]) =>
        (message ?? '').startsWith('component cycle'),
      ),
    ).toEqual([[OUTER, `${AT}.id`, 'component cycle: outer → z → outer']]);
  });

  it('a key that no candidate has is an error at values.<key>', () => {
    const report = swap(
      bySwitch({ a: 'a', b: 'b' }, { values: { label: 'L', ghost: 1 } }),
    );
    expect(errorsAt(report)).toEqual([
      [OUTER, `${AT}.values.ghost`, 'no type this node can draw has the field "ghost"'],
    ]);
  });

  it('a node with a single candidate keeps the message with the type', () => {
    const report = swap(bySwitch({ a: 'a' }, { values: { label: 'L', ghost: 1 } }));
    expect(errorsAt(report)).toEqual([
      [OUTER, `${AT}.values.ghost`, 'the type "a" has no field "ghost"'],
    ]);
  });

  it('the required field of any candidate must be given, naming the type', () => {
    const report = swap(bySwitch({ a: 'a', b: 'b' }, { values: { size: 3 } }));
    expect(errorsAt(report)).toEqual([
      [OUTER, `${AT}.values`, 'required field of "a" missing in values: label'],
    ]);
  });

  it('a value that fails for a candidate that has the key is reported once', () => {
    const both = {
      a: {
        fields: [{ key: 'tone', type: 'enum', options: ['calm'] }],
        component: component('a', [text('tone')]),
      },
      b: {
        fields: [{ key: 'tone', type: 'enum', options: ['loud'] }],
        component: component('b', [text('tone')]),
      },
    };
    const report = swap(bySwitch({ a: 'a', b: 'b' }, { values: { tone: 'wild' } }), both);
    expect(errorsAt(report)).toEqual([
      [OUTER, `${AT}.values.tone`, '"wild" is not an option of the field "tone"'],
    ]);
  });

  it('the forms that are not a closed list of types are an error at the id', () => {
    const open = [
      { $concat: ['a', 'b'] },
      { $field: 'title' },
      { $field: 'n' },
      { $field: 'missing' },
      { $if: { $field: 'kind' }, then: { $concat: ['a'] }, else: 'a' },
      { $switch: 'kind', cases: { a: { $field: 'kind' } } },
    ];
    for (const id of open) {
      const report = swap(node('', { id, values: { label: 'L' } }));
      expect(errorsAt(report).filter(([, path]) => path === `${AT}.id`)).toContainEqual([
        OUTER,
        `${AT}.id`,
        'the id of a component node must resolve to a known list of types: a literal, $field of an enum field, or $switch/$if with literal results',
      ]);
    }
  });

  it('a $if with literal results and a nested $switch is a closed list', () => {
    const id = {
      $if: { $field: 'n' },
      then: { $switch: 'kind', cases: { a: 'a' }, default: 'b' },
      else: 'a',
    };
    expect(errorsAt(swap(node('', { id, values: { label: 'L' } })))).toEqual([]);
  });

  it('an empty result is not a type: no error', () => {
    const id = { $switch: 'kind', cases: { a: 'a', b: null, c: '' } };
    expect(errorsAt(swap(node('', { id, values: { label: 'L' } })))).toEqual([]);
  });

  it('inside a repeat, an enum column is a closed list and a column that is not an enum is open', () => {
    const items = (columns: Raw[]): Raw[] => [
      ...OUTER_FIELDS.filter((f) => f.key !== 'items'),
      { key: 'kind', type: 'enum', options: ['a', 'b'] },
      { key: 'items', type: 'table', columns },
    ];
    const repeat = (id: Raw): Raw => ({
      type: 'repeat',
      field: 'items',
      template: {
        type: 'frame',
        children: [node('', { id, values: { label: 'L' } })],
      },
    });
    const at = 'template.children[0].template.children[0].id';
    const closed = build({
      outer: [repeat({ $field: 'k' })],
      outerFields: items([{ key: 'k', type: 'enum', options: ['a'] }]),
      types: swapTypes,
    });
    expect(errorsAt(closed)).toEqual([]);
    // the column shadows the top-level enum field of the same name
    const shadowed = build({
      outer: [repeat({ $field: 'kind' })],
      outerFields: items([{ key: 'kind', type: 'string' }]),
      types: swapTypes,
    });
    expect(errorsAt(shadowed).map(([, path]) => path)).toEqual([at]);
    const plain = build({
      outer: [repeat({ $field: 'k' })],
      outerFields: items([{ key: 'k', type: 'string' }]),
      types: swapTypes,
    });
    expect(errorsAt(plain).map(([, path]) => path)).toEqual([at]);
  });
});
