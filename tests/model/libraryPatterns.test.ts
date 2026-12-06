// The package side of `patterns` (`formatVersion` 32, stage #3591, SP1; decisions 10 and 13): level 1 of
// `validateLibrary` looks for each entry's `file` and `doc` in the package. The pattern file's content
// is not opened here (SP2).
import { describe, expect, it } from 'vitest';
import {
  validateLibrary,
  type LibraryFile,
  type LibraryIssue,
} from '../../src/model/library';
import { parseSpec, usesPackageFiles } from '../../src/model';

const SPEC = 'ui.spec.json';

function specJson(patterns: unknown): string {
  return JSON.stringify({
    format: 'mapping-spec',
    formatVersion: 32,
    id: 'ui',
    name: 'UI',
    version: 1,
    layers: [
      {
        id: 'controls',
        name: 'Controls',
        color: '#112233',
        annotationTypes: [{ id: 'button', name: 'Button', fields: [] }],
      },
    ],
    ...(patterns === undefined ? {} : { patterns }),
  });
}

const PATTERNS = [
  {
    id: 'team-list',
    name: 'Team list',
    file: 'patterns/team-list.json',
    doc: 'patterns/team-list.md',
  },
  { id: 'wide', name: 'Wide', file: 'patterns/wide.json' },
];

const TREE_FILE = JSON.stringify({ tree: { type: 'button' } });

function pack(extra: LibraryFile[] = [], patterns: unknown = PATTERNS): LibraryFile[] {
  return [
    { path: SPEC, text: specJson(patterns) },
    { path: 'patterns/team-list.json', text: TREE_FILE },
    { path: 'patterns/team-list.md', text: '# Team list\n' },
    { path: 'patterns/wide.json', text: TREE_FILE },
    ...extra,
  ];
}

const report = (files: LibraryFile[]) =>
  validateLibrary({ files, specPath: SPEC, level: 1 });
const line = (i: LibraryIssue): string =>
  `${i.severity}|${i.file}|${i.path}|${i.message}`;
const lines = (files: LibraryFile[]): string[] => {
  const r = report(files);
  return [...r.errors, ...r.warnings].map(line);
};

describe('usesPackageFiles', () => {
  it('is true for a specialization whose only package citation is patterns', () => {
    const parsed = parseSpec(JSON.parse(specJson(PATTERNS)));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    expect(usesPackageFiles(parsed.spec)).toBe(true);
    const without = parseSpec(JSON.parse(specJson(undefined)));
    if (!without.ok) throw new Error(JSON.stringify(without.issues));
    expect(usesPackageFiles(without.spec)).toBe(false);
  });
});

describe('the files a pattern cites', () => {
  it('a package whose entries cite existing files has no problem and no "not referenced" warning', () => {
    expect(lines(pack())).toEqual([]);
  });

  it('a package without patterns is never an error or a warning', () => {
    expect(lines([{ path: SPEC, text: specJson(undefined) }])).toEqual([]);
  });

  it('a cited file that is not in the package gives file not found at patterns[i].file', () => {
    const files = pack().filter((f) => f.path !== 'patterns/wide.json');
    expect(lines(files)).toEqual([
      `error|${SPEC}|patterns[1].file|file not found: patterns/wide.json`,
    ]);
  });

  it('a cited document that is not in the package gives file not found at patterns[i].doc', () => {
    const files = pack().filter((f) => f.path !== 'patterns/team-list.md');
    expect(lines(files)).toEqual([
      `error|${SPEC}|patterns[0].doc|file not found: patterns/team-list.md`,
    ]);
  });

  it('a file or document that came without its text gives the "not read" text', () => {
    const files = pack().map((f) =>
      f.path === 'patterns/wide.json' ? { path: f.path, binary: true } : f,
    );
    expect(lines(files)).toEqual([
      'error|patterns/wide.json||the file content was not read (expected the text)',
    ]);
  });

  it('an empty document gives empty document at patterns[i].doc', () => {
    const files = pack().map((f) =>
      f.path === 'patterns/team-list.md' ? { path: f.path, text: '  \n' } : f,
    );
    expect(lines(files)).toEqual([`warning|${SPEC}|patterns[0].doc|empty document`]);
  });

  it('a package file nobody cites is still not referenced', () => {
    expect(lines(pack([{ path: 'patterns/extra.json', text: TREE_FILE }]))).toEqual([
      'warning|patterns/extra.json||file not referenced by the specialization',
    ]);
  });
});

describe('the content of a pattern file (level 1)', () => {
  const withFile = (name: string, text: string): LibraryFile[] =>
    pack().map((f) => (f.path === name ? { path: name, text } : f));

  it('text that is not JSON gives invalid JSON with the file and an empty path', () => {
    const out = lines(withFile('patterns/wide.json', '{ "tree": '));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/^error\|patterns\/wide\.json\|\|invalid JSON: /);
  });

  it('a shape mistake gives its text, with the file and the path inside it', () => {
    expect(
      lines(withFile('patterns/wide.json', '{"tree":{"type":"button","rect":1}}')),
    ).toEqual([
      expect.stringMatching(/^error\|patterns\/wide\.json\|tree\|/),
    ] as string[]);
    expect(lines(withFile('patterns/wide.json', '{}'))).toEqual([
      'error|patterns/wide.json|tree|required',
    ]);
  });

  it('an alias is refused at its key', () => {
    expect(
      lines(withFile('patterns/wide.json', '{"tree":{"type":"button","as":"a"}}')),
    ).toEqual(['error|patterns/wide.json|tree.as|a pattern stores no alias']);
  });
});

// ---------------------------------------------------------------------------------------
// Level 2: the checks by node, on a small inline package
// ---------------------------------------------------------------------------------------

function component(id: string, slots: { id: string }[], fields: string[] = []): string {
  return JSON.stringify({
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size: { width: 100, height: 40 },
    template: {
      type: 'frame',
      name: id,
      layout: { type: 'column' },
      children: [
        ...fields.map((f) => ({ type: 'text', name: f, text: { $field: f } })),
        ...slots.map((s) => ({
          type: 'slot',
          id: s.id,
          name: s.id,
          width: 'fill',
          height: 'hug',
        })),
      ],
    },
  });
}

const TYPES = [
  {
    id: 'screen',
    name: 'Screen',
    component: 'components/screen.json',
    fields: [],
    slots: [{ id: 'top', accepts: ['app-bar'], max: 1 }, { id: 'content' }],
  },
  {
    id: 'app-bar',
    name: 'App bar',
    component: 'components/app-bar.json',
    fields: [{ key: 'title', type: 'string' }],
  },
  {
    id: 'column',
    name: 'Column',
    component: 'components/column.json',
    fields: [],
    slots: [{ id: 'items' }],
  },
  {
    id: 'text',
    name: 'Text',
    component: 'components/text.json',
    fields: [
      { key: 'text', type: 'string' },
      { key: 'role', type: 'enum', options: ['body', 'caption'] },
      { key: 'size', type: 'number' },
    ],
  },
  { id: 'bare', name: 'Bare', fields: [] },
  {
    id: 'bar-only',
    name: 'Bar only',
    component: 'components/bar-only.json',
    fields: [],
    slots: [{ id: 'only', accepts: ['app-bar'], max: 1 }],
  },
];

function level2Spec(): string {
  return JSON.stringify({
    format: 'mapping-spec',
    formatVersion: 32,
    id: 'ui',
    name: 'UI',
    version: 1,
    layers: [{ id: 'all', name: 'All', color: '#112233', annotationTypes: TYPES }],
    patterns: [{ id: 'p', name: 'P', file: 'patterns/p.json' }],
  });
}

function pack2(pattern: unknown, others: LibraryFile[] = []): LibraryFile[] {
  return [
    { path: SPEC, text: level2Spec() },
    {
      path: 'components/screen.json',
      text: component('screen', [{ id: 'top' }, { id: 'content' }]),
    },
    { path: 'components/app-bar.json', text: component('app-bar', [], ['title']) },
    { path: 'components/column.json', text: component('column', [{ id: 'items' }]) },
    {
      path: 'components/text.json',
      text: component('text', [], ['text', 'role', 'size']),
    },
    { path: 'components/bar-only.json', text: component('bar-only', [{ id: 'only' }]) },
    {
      path: 'patterns/p.json',
      text: typeof pattern === 'string' ? pattern : JSON.stringify(pattern),
    },
    ...others,
  ];
}

const full = (files: LibraryFile[]) =>
  validateLibrary({ files, specPath: SPEC, level: 2 });
const found = (files: LibraryFile[]): string[] => {
  const r = full(files);
  return [...r.errors, ...r.warnings].map(
    (i) => `${i.severity}|${i.file}|${i.path}|${i.message}`,
  );
};
const P = 'patterns/p.json';
const text = (t: string, extra: object = {}) => ({
  type: 'text',
  values: { text: t },
  ...extra,
});

describe('a valid pattern (level 2)', () => {
  it('has no error and no warning, with the own id written plain or prefixed', () => {
    expect(
      found(
        pack2({
          tree: {
            type: 'ui/screen',
            children: [
              { type: 'app-bar', values: { title: 'Team' } },
              { type: 'column', children: [text('a'), text('b', { name: 'Second' })] },
            ],
          },
          states: [{ id: 'empty', tree: { type: 'screen', children: [text('Nobody')] } }],
        }),
      ),
    ).toEqual([]);
  });
});

describe('the type of a node (level 2)', () => {
  it('a type the specialization does not have', () => {
    expect(found(pack2({ tree: { type: 'nope' } }))).toEqual([
      `error|${P}|tree.type|type "nope" does not exist in the specialization`,
    ]);
  });

  it('a type of another specialization', () => {
    expect(found(pack2({ tree: { type: 'other/screen' } }))).toEqual([
      `error|${P}|tree.type|a pattern uses only the types of its own specialization`,
    ]);
  });

  it('a type without a component', () => {
    expect(
      found(pack2({ tree: { type: 'screen', children: [{ type: 'bare' }] } })),
    ).toEqual([`error|${P}|tree.children[0].type|the type "bare" has no component`]);
  });
});

describe('the values of a node (level 2)', () => {
  it('a key that is not a field, a wrong kind and an option outside the field', () => {
    expect(
      found(
        pack2({
          tree: {
            type: 'screen',
            children: [
              text('x', { values: { text: 'x', nope: 1 } }),
              text('x', { values: { size: 'big' } }),
              text('x', { values: { role: 'huge' } }),
            ],
          },
        }),
      ),
    ).toEqual([
      expect.stringContaining(
        `error|${P}|tree.children[0].values.nope|"nope" is not a field of the type`,
      ),
      expect.stringContaining(`error|${P}|tree.children[1].values.size|`),
      expect.stringContaining(`error|${P}|tree.children[2].values.role|`),
    ]);
  });

  it('an empty value is read as no value, as creation does', () => {
    expect(
      found(
        pack2({
          tree: { type: 'screen', children: [text('', { values: { text: '' } })] },
        }),
      ),
    ).toEqual([]);
  });
});

describe('the slots of a node (level 2)', () => {
  it('the root has no slot', () => {
    expect(found(pack2({ tree: { type: 'screen', slot: 'content' } }))).toEqual([
      `error|${P}|tree.slot|the root of a pattern has no slot`,
    ]);
  });

  it("a child names a slot its parent does not have, with the parent's type", () => {
    expect(
      found(pack2({ tree: { type: 'screen', children: [text('a', { slot: 'side' })] } })),
    ).toEqual([`error|${P}|tree.children[0].slot|the type "screen" has no slot "side"`]);
  });

  it('children under a component with no slot', () => {
    expect(
      found(
        pack2({
          tree: { type: 'screen', children: [{ type: 'text', children: [text('a')] }] },
        }),
      ),
    ).toEqual([
      `error|${P}|tree.children[0].children|the type "text" has no slot for children`,
    ]);
  });

  it('a child that no slot of its parent accepts is a warning, and the package stays valid', () => {
    const r = full(pack2({ tree: { type: 'bar-only', children: [text('a')] } }));
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((i) => `${i.file}|${i.path}|${i.message}`)).toEqual([
      `${P}|tree.children[0]|no slot of "bar-only" accepts "text"`,
    ]);
  });

  it('a slot that takes at most one gives a warning at the first child beyond it, once', () => {
    const bar = { type: 'app-bar', values: { title: 'a' } };
    const r = full(pack2({ tree: { type: 'bar-only', children: [bar, bar, bar] } }));
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((i) => `${i.file}|${i.path}|${i.message}`)).toEqual([
      `${P}|tree.children[1]|the slot "only" of "bar-only" takes at most 1`,
    ]);
  });

  it('a child that goes to a free slot beyond a full one needs no warning', () => {
    const bar = { type: 'app-bar', values: { title: 'a' } };
    expect(
      full(pack2({ tree: { type: 'screen', children: [bar, bar] } })).warnings,
    ).toEqual([]);
  });

  it('a requested slot is checked by hand for what it accepts', () => {
    const files = pack2({
      tree: { type: 'screen', children: [text('a', { slot: 'top' })] },
    });
    const r = full(files);
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((i) => `${i.path}|${i.message}`)).toEqual([
      'tree.children[0]|no slot of "screen" accepts "text"',
    ]);
  });
});

describe('every problem at once (level 2)', () => {
  it('three mistakes in three nodes give three issues, each with its path', () => {
    expect(
      found(
        pack2({
          tree: {
            type: 'screen',
            children: [
              { type: 'nope' },
              text('a', { values: { role: 'huge' } }),
              { type: 'bare' },
            ],
          },
        }),
      ),
    ).toEqual([
      `error|${P}|tree.children[0].type|type "nope" does not exist in the specialization`,
      expect.stringContaining(`error|${P}|tree.children[1].values.role|`),
      `error|${P}|tree.children[2].type|the type "bare" has no component`,
    ]);
  });

  it('a broken pattern file does not stop another file from being checked', () => {
    const files = pack2('{ "tree": ', []);
    files.push({
      path: 'patterns/q.json',
      text: JSON.stringify({ tree: { type: 'nope' } }),
    });
    const spec = JSON.parse(level2Spec());
    spec.patterns.push({ id: 'q', name: 'Q', file: 'patterns/q.json' });
    files[0] = { path: SPEC, text: JSON.stringify(spec) };
    const out = found(files);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatch(/^error\|patterns\/p\.json\|\|invalid JSON/);
    expect(out[1]).toBe(
      'error|patterns/q.json|tree.type|type "nope" does not exist in the specialization',
    );
  });

  it('the states are checked too, with the path of the state', () => {
    expect(
      found(
        pack2({
          tree: { type: 'screen' },
          states: [
            { id: 'empty', tree: { type: 'screen', children: [{ type: 'nope' }] } },
          ],
        }),
      ),
    ).toEqual([
      `error|${P}|states[0].tree.children[0].type|type "nope" does not exist in the specialization`,
    ]);
  });
});
