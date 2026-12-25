// Library validator on three levels (`validateLibrary`, Library stage, phase B1). The
// engine's `loadLibrary` has its own test in `tests/model/components/library.test.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { M3_FILES } from '../../viewer/samples/samplesMaterial3';
import {
  type LibraryFile,
  type LibraryInput,
  type LibraryIssue,
  validateLibrary,
} from '../../src/model/library';
import { parseSpec, type Spec } from '../../src/model/spec';

// ---------------------------------------------------------------------------------------
// A small, valid package, built in memory
// ---------------------------------------------------------------------------------------

const SPEC = 'mini.spec.json';

const FONT = { family: 'Roboto', size: 14, weight: 500, lineHeight: 20 };

const BUTTON_COMPONENT = {
  format: 'mapping-component',
  formatVersion: 1,
  id: 'mini-button',
  name: 'Button',
  size: { width: 120, height: 40 },
  minSize: { width: 96, height: 40 },
  preview: { label: 'Save', variant: 'primary' },
  template: {
    type: 'frame',
    name: 'button',
    layout: { type: 'row', padding: [0, 16], align: 'center', justify: 'center' },
    fill: { $switch: 'variant', cases: { primary: '#6750A4' }, default: '#FFFFFF' },
    children: [
      {
        type: 'text',
        name: 'label',
        text: { $field: 'label', default: 'Button' },
        font: FONT,
        color: '#000000',
      },
    ],
  },
};

const CARD_COMPONENT = {
  format: 'mapping-component',
  formatVersion: 1,
  id: 'mini-card',
  name: 'Card',
  size: { width: 200, height: 120 },
  minSize: { width: 120, height: 60 },
  preview: { title: 'Title' },
  template: {
    type: 'frame',
    name: 'card',
    layout: { type: 'none' },
    fill: '#F3EDF7',
    children: [
      {
        type: 'text',
        name: 'title',
        text: { $field: 'title', default: 'Title' },
        font: FONT,
        color: '#000000',
        anchors: { left: 8, top: 8 },
      },
      {
        type: 'slot',
        name: 'content',
        anchors: { left: 8, right: 8, top: 32, bottom: 8 },
        layout: { type: 'column', gap: 4 },
      },
    ],
  },
};

const SPEC_JSON = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: 'mini',
  name: 'Mini',
  version: 2,
  fonts: [{ family: 'Roboto', file: 'fonts/Roboto-Medium.ttf', weight: 500 }],
  origins: [
    {
      system: 'sdui',
      node: { type: 'type', props: 'props', children: 'children' },
      screen: {
        width: { path: 'screen.width' },
        height: { path: 'screen.height' },
        roots: [{ path: 'content' }],
      },
      examples: [{ name: 'Home', file: 'examples/home.sdui.json' }],
    },
  ],
  layers: [
    {
      id: 'ui',
      name: 'Interface',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'mini-button',
          name: 'Button',
          labelField: 'label',
          component: 'components/mini-button.json',
          doc: 'docs/mini-button.md',
          examples: [
            { name: 'Primary', values: { label: 'Save', variant: 'primary' } },
            { name: 'Text', values: { label: 'Cancel', variant: 'text' } },
            { name: 'SDUI node', system: 'sdui', file: 'examples/button.sdui.json' },
          ],
          sources: [{ system: 'sdui', name: 'Button' }],
          fields: [
            {
              key: 'label',
              type: 'string',
              required: true,
              sources: [{ system: 'sdui', path: 'text' }],
            },
            {
              key: 'variant',
              type: 'enum',
              options: ['primary', 'text'],
              default: 'primary',
              sources: [{ system: 'sdui', path: 'style' }],
            },
          ],
        },
        {
          id: 'mini-card',
          name: 'Card',
          component: 'components/mini-card.json',
          sources: [{ system: 'sdui', name: 'Card', slot: 'content' }],
          fields: [
            {
              key: 'title',
              type: 'string',
              sources: [{ system: 'sdui', path: 'title' }],
            },
          ],
        },
      ],
    },
  ],
};

const HOME_JSON = {
  screen: { width: 360, height: 640 },
  content: {
    type: 'Card',
    props: { title: 'Hello' },
    children: [{ type: 'Button', props: { text: 'Go', style: 'primary' } }],
  },
};

const BUTTON_NODE_JSON = { type: 'Button', props: { text: 'Save', style: 'text' } };

const json = (value: unknown): string => JSON.stringify(value, null, 2);

function miniPackage(): LibraryFile[] {
  return [
    { path: SPEC, text: json(SPEC_JSON) },
    { path: 'components/mini-button.json', text: json(BUTTON_COMPONENT) },
    { path: 'components/mini-card.json', text: json(CARD_COMPONENT) },
    { path: 'docs/mini-button.md', text: '# Button\n\nMain action.\n' },
    { path: 'examples/button.sdui.json', text: json(BUTTON_NODE_JSON) },
    { path: 'examples/home.sdui.json', text: json(HOME_JSON) },
    { path: 'fonts/Roboto-Medium.ttf', binary: true },
    { path: 'fonts/README.txt', text: 'Font license.' },
  ];
}

// ---------------------------------------------------------------------------------------
// Editing the package files (no `any`: the JSON is walked as `unknown`)
// ---------------------------------------------------------------------------------------

type JsonPath = readonly (string | number)[];

function setIn(root: unknown, path: JsonPath, value: unknown): void {
  let node: unknown = root;
  for (const key of path.slice(0, -1)) node = Reflect.get(Object(node), key);
  const last = path[path.length - 1];
  if (last === undefined) throw new Error('empty path');
  if (value === undefined) Reflect.deleteProperty(Object(node), last);
  else Reflect.set(Object(node), last, value);
}

/** Replaces (or, with `undefined`, deletes) the value at a JSON path of a package file. */
function patch(
  files: readonly LibraryFile[],
  path: string,
  at: JsonPath,
  value: unknown,
): LibraryFile[] {
  return files.map((file) => {
    if (file.path !== path) return file;
    const data: unknown = JSON.parse(file.text ?? 'null');
    setIn(data, at, value);
    return { ...file, text: json(data) };
  });
}

const without = (files: readonly LibraryFile[], path: string): LibraryFile[] =>
  files.filter((f) => f.path !== path);

const withText = (
  files: readonly LibraryFile[],
  path: string,
  text: string,
): LibraryFile[] => files.map((f) => (f.path === path ? { ...f, text } : f));

const TYPE0 = ['layers', 0, 'annotationTypes', 0] as const;
const TYPE1 = ['layers', 0, 'annotationTypes', 1] as const;

const validate = (
  files: readonly LibraryFile[],
  extra: Partial<LibraryInput> = {},
): ReturnType<typeof validateLibrary> => validateLibrary({ files, ...extra });

/** `[severity, file, path, message]` to compare without noise. */
const brief = (issue: LibraryIssue): [string, string, string, string] => [
  issue.severity,
  issue.file,
  issue.path,
  issue.message,
];

// ---------------------------------------------------------------------------------------
// Valid package
// ---------------------------------------------------------------------------------------

describe('validateLibrary: component font family', () => {
  const family = (value: string): LibraryIssue[] =>
    validate(
      patch(
        miniPackage(),
        'components/mini-button.json',
        ['template', 'children', 0, 'font', 'family'],
        value,
      ),
    ).warnings.slice();

  it('a family that CSS does not accept is a warning, with the node path and the value', () => {
    const warnings = family('"Segoe UI, Roboto');
    expect(warnings.map(brief)).toEqual([
      [
        'warning',
        'components/mini-button.json',
        'template.children[0].font.family',
        expect.stringContaining('"Segoe UI, Roboto'),
      ],
    ]);
  });

  it('a valid stack does not warn', () => {
    expect(family('system-ui, "Segoe UI", sans-serif')).toEqual([]);
  });
});

describe('validateLibrary: valid package', () => {
  it('has no error or warning, and the summary counts the package', () => {
    const report = validate(miniPackage());
    expect(report.issues.map(brief)).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.spec?.id).toBe('mini');
    expect(report.summary).toEqual({
      level: 3,
      types: 2,
      components: 2,
      docs: 1,
      examples: 4, // 3 of the mini-button type + 1 example screen of the origin
      fonts: 1,
      images: 0,
    });
  });

  it('docs counts the package documents and the external ones (docRepos), and agrees with the number of types with a doc', () => {
    const spec = structuredClone(SPEC_JSON) as unknown as {
      formatVersion: number;
      docRepos: unknown[];
      layers: { annotationTypes: Record<string, unknown>[] }[];
    };
    spec.formatVersion = 11;
    spec.docRepos = [{ id: 'design-docs', url: 'https://git.example.com/g/design-docs' }];
    spec.layers[0]!.annotationTypes[1]!.doc = {
      repo: 'design-docs',
      path: 'components/card.md',
    };
    const files = miniPackage().map((f) =>
      f.path === SPEC ? { ...f, text: json(spec) } : f,
    );
    const report = validateLibrary({ files, specPath: SPEC });
    expect(report.errors).toEqual([]);
    expect(report.summary.docs).toBe(2);
  });

  it('finds the specialization on its own or by specPath, with the package in a subfolder', () => {
    const nested = miniPackage().map((f) => ({ ...f, path: `pack/${f.path}` }));
    expect(validate(nested).issues).toEqual([]);
    expect(validate(nested, { specPath: `pack/${SPEC}` }).issues).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------
// A package broken by rule
// ---------------------------------------------------------------------------------------

describe('validateLibrary: level 1 (each file)', () => {
  it('without a specialization in the package: one package error and nothing else', () => {
    const report = validate([{ path: 'a.md', text: 'x' }]);
    expect(report.ok).toBe(false);
    expect(report.issues.map(brief)).toEqual([
      [
        'error',
        '',
        '',
        'no specialization found: the package needs a .json file with "format": "mapping-spec"',
      ],
    ]);
    expect(report.spec).toBeUndefined();
    expect(report.summary).toEqual({
      level: 1,
      types: 0,
      components: 0,
      docs: 0,
      examples: 0,
      fonts: 0,
      images: 0,
    });
  });

  it('two specializations without specPath: asks to say which; with a nonexistent specPath: error on the file', () => {
    const two = [...miniPackage(), { path: 'other.spec.json', text: json(SPEC_JSON) }];
    expect(validate(two).issues.map(brief)).toEqual([
      [
        'error',
        '',
        '',
        'there are 2 specializations in the package (mini.spec.json, other.spec.json): say which one to validate',
      ],
    ]);
    expect(
      validate(miniPackage(), { specPath: 'nothing.json' }).issues.map(brief),
    ).toEqual([
      ['error', 'nothing.json', '', 'specialization file not found: nothing.json'],
    ]);
  });

  it('invalid specialization: the parseSpec error with the path; no level 2 or 3', () => {
    // The component is still broken, but without a readable specialization nobody reads it.
    const files = patch(miniPackage(), SPEC, [...TYPE0, 'fields', 0, 'type'], 'wrong');
    const report = validate(withText(files, 'components/mini-button.json', '{'));
    expect(report.ok).toBe(false);
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]).toMatchObject({
      file: SPEC,
      path: 'layers[0].annotationTypes[0].fields[0].type',
      severity: 'error',
    });
    expect(report.errors[0]?.message).toContain('"wrong" is invalid');
    expect(report.spec).toBeUndefined();
    expect(report.summary.level).toBe(1);
  });

  it('specialization with broken JSON', () => {
    const report = validate(withText(miniPackage(), SPEC, '{"format": "mapping-spec",'));
    // Not a specialization candidate: the package is left with none.
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]?.message).toContain('no specialization found');
    const named = validate(withText(miniPackage(), SPEC, '{oops'), { specPath: SPEC });
    expect(named.errors).toHaveLength(1);
    expect(named.errors[0]).toMatchObject({ file: SPEC, path: '' });
    expect(named.errors[0]?.message).toContain('invalid JSON');
  });

  it('invalid component: errors on its file, with the path inside it; the other one carries on', () => {
    const files = patch(
      miniPackage(),
      'components/mini-button.json',
      ['formatVersion'],
      9,
    );
    const report = validate(files);
    expect(report.ok).toBe(false);
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        'components/mini-button.json',
        'formatVersion',
        'expected 1, 2, 3, 4, 5, 6, 7 or 8',
      ],
    ]);
    // The button does not go through level 3, but the example screen of the origin still uses it and warns.
    expect(report.warnings.map(brief)).toEqual([
      [
        'warning',
        SPEC,
        'origins[0].examples[0].file',
        'example screen "Home" of the system "sdui": content.children[0]: type without a component: mini-button',
      ],
    ]);
  });

  it('component with broken JSON', () => {
    const report = validate(
      withText(miniPackage(), 'components/mini-card.json', '{oops'),
    );
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]).toMatchObject({
      file: 'components/mini-card.json',
      path: '',
    });
    expect(report.errors[0]?.message).toContain('invalid JSON');
  });

  it('component pointing to a file that does not exist', () => {
    const report = validate(without(miniPackage(), 'components/mini-card.json'));
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'layers[0].annotationTypes[1].component',
        'file not found: components/mini-card.json',
      ],
    ]);
  });

  it('the missing file error carries a code and parameters for the interface to translate', () => {
    const report = validate(without(miniPackage(), 'components/mini-card.json'));
    expect(report.errors[0]).toMatchObject({
      code: 'library.fileNotFound',
      params: { path: 'components/mini-card.json' },
    });
  });

  it('example with table rows in the wrong format: code and parameters at level 1', () => {
    const files = patch(
      patch(miniPackage(), SPEC, [...TYPE0, 'fields', 2], {
        key: 'rows',
        type: 'table',
        columns: [{ key: 'c', type: 'string' }],
      }),
      SPEC,
      [...TYPE0, 'examples', 0, 'values'],
      { rows: [{ nothing: 'x' }, 'y'] },
    );
    const report = validate(files, { level: 1 });
    expect(report.errors).toHaveLength(2);
    expect(report.errors[0]).toMatchObject({
      file: SPEC,
      path: 'layers[0].annotationTypes[0].examples[0].values.rows[0].nothing',
      message: '"nothing" is not a column of "rows"',
      code: 'spec.exampleNotColumn',
      params: { key: 'nothing', field: 'rows' },
    });
    expect(report.errors[1]).toMatchObject({
      path: 'layers[0].annotationTypes[0].examples[0].values.rows[1]',
      message: 'must be an object (column → value)',
      code: 'spec.exampleRowNotObject',
    });
    expect(report.errors[1]).not.toHaveProperty('params');
  });

  it('doc pointing to a file that does not exist', () => {
    const report = validate(without(miniPackage(), 'docs/mini-button.md'));
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'layers[0].annotationTypes[0].doc',
        'file not found: docs/mini-button.md',
      ],
    ]);
  });

  it('an empty .md is a warning, not an error', () => {
    const report = validate(withText(miniPackage(), 'docs/mini-button.md', '  \n'));
    expect(report.ok).toBe(true);
    expect(report.warnings.map(brief)).toEqual([
      ['warning', 'docs/mini-button.md', '', 'empty document'],
    ]);
  });

  it('.json and .md that nobody references are a warning; other files pass', () => {
    const files = [
      ...miniPackage(),
      { path: 'components/old.json', text: '{}' },
      { path: 'docs/loose.md', text: '# loose' },
      { path: 'fonts/Other.ttf', binary: true },
    ];
    const report = validate(files);
    expect(report.ok).toBe(true);
    expect(report.warnings.map(brief)).toEqual([
      ['warning', 'components/old.json', '', 'file not referenced by the specialization'],
      ['warning', 'docs/loose.md', '', 'file not referenced by the specialization'],
    ]);
  });

  it('specialization warnings (specWarnings) come in as a warning, at its path', () => {
    const files = patch(miniPackage(), SPEC, ['platforms'], [{ id: 'web', name: 'Web' }]);
    const report = validate(files, { level: 1 });
    expect(report.ok).toBe(true);
    expect(report.warnings.map((w) => [w.file, w.path])).toEqual([
      [SPEC, 'layers[0].annotationTypes[0]'],
      [SPEC, 'layers[0].annotationTypes[1]'],
      [SPEC, 'platforms[0]'],
    ]);
  });
});

describe('validateLibrary: level 2 (consistency across files)', () => {
  it('field cited by the template that does not exist in the type: error on the component, at the point of the citation', () => {
    const files = patch(
      miniPackage(),
      'components/mini-button.json',
      ['template', 'children', 0, 'text', '$field'],
      'caption',
    );
    const report = validate(files);
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        'components/mini-button.json',
        'template.children[0].text.$field',
        'the drawing uses the field "caption", which the type "mini-button" does not declare',
      ],
    ]);
    // And the field that the drawing stopped using becomes a warning on the type.
    expect(report.warnings.map(brief)).toContainEqual([
      'warning',
      SPEC,
      'layers[0].annotationTypes[0].fields[0]',
      'the field "label" of the type "mini-button" is not used by the drawing of the component components/mini-button.json',
    ]);
  });

  it('a field that the drawing does not use but the code does (params, values, variants or notes) warns library.fieldOnlyInCode, not fieldUnused', () => {
    // Four extra fields in the first type; none is drawn by the component.
    const fieldsAt = ['layers', 0, 'annotationTypes', 0, 'fields'] as const;
    const base = miniPackage();
    const type = (
      JSON.parse(base[0]?.text ?? '{}') as {
        layers: { annotationTypes: { fields: unknown[] }[] }[];
      }
    ).layers[0]?.annotationTypes[0];
    const extras = [
      { key: 'byParams', type: 'string' },
      { key: 'byValues', type: 'enum', options: ['a', 'b'] },
      { key: 'byNotes', type: 'string' },
      { key: 'forgotten', type: 'string' },
    ];
    let files = patch(base, SPEC, [...fieldsAt], [...(type?.fields ?? []), ...extras]);
    files = patch(files, SPEC, ['formatVersion'], 9);
    files = patch(files, SPEC, ['platforms'], [{ id: 'web', name: 'Web' }]);
    files = patch(files, SPEC, ['layers', 0, 'annotationTypes', 0, 'code'], {
      web: {
        symbol: 'MiniButton',
        params: { byParams: 'p' },
        values: { byValues: { a: 'A', b: 'B' } },
        notes: 'The `byNotes` becomes the modifier; forgotten_not does not count.',
      },
    });
    const warnings = validate(files).warnings;
    const keysOf = (code: string) =>
      warnings.filter((w) => w.code === code).map((w) => w.params?.key);
    // Only a field neither drawn nor coded keeps `library.fieldUnused`.
    expect(keysOf('library.fieldUnused')).toContain('forgotten');
    for (const key of ['byParams', 'byValues', 'byNotes']) {
      expect(keysOf('library.fieldUnused'), key).not.toContain(key);
      expect(keysOf('library.fieldOnlyInCode'), key).toContain(key);
    }
    expect(keysOf('library.fieldOnlyInCode')).not.toContain('forgotten');
    expect(
      warnings.find(
        (w) => w.code === 'library.fieldOnlyInCode' && w.params?.key === 'byParams',
      )?.params,
    ).toEqual({
      key: 'byParams',
      typeId: 'mini-button',
      path: 'components/mini-button.json',
    });
    expect(
      warnings.find(
        (w) => w.code === 'library.fieldOnlyInCode' && w.params?.key === 'byParams',
      )?.message,
    ).toBe(
      'the field "byParams" of the type "mini-button" is used only by the code; draw it in components/mini-button.json, or mark it codeOnly if it does not change the look',
    );
  });

  describe('root weight (LG6)', () => {
    const weighted = (field: string) =>
      patch(
        patch(miniPackage(), 'components/mini-button.json', ['formatVersion'], 4),
        'components/mini-button.json',
        ['weight'],
        { $field: field },
      );
    const withWeightField = (files: LibraryFile[]): LibraryFile[] => {
      const spec = JSON.parse(files.find((f) => f.path === SPEC)?.text ?? '{}') as {
        layers: { annotationTypes: { fields: unknown[] }[] }[];
      };
      const fields = spec.layers[0]?.annotationTypes[0]?.fields ?? [];
      return patch(
        files,
        SPEC,
        [...TYPE0, 'fields'],
        [...fields, { key: 'share', type: 'number' }],
      );
    };

    it('a field that only the root weight reads is used: no library.fieldUnused', () => {
      const files = withWeightField(weighted('share'));
      const report = validate(files);
      expect(report.errors).toEqual([]);
      const unused = report.warnings
        .filter((w) => w.code === 'library.fieldUnused')
        .map((w) => w.params?.key);
      expect(unused).not.toContain('share');
    });

    it('a $container name that is not width, height or a set, cited only by the root weight, is an error at weight', () => {
      const files = patch(
        patch(miniPackage(), 'components/mini-button.json', ['formatVersion'], 4),
        'components/mini-button.json',
        ['weight'],
        { $switch: '$container.nope', cases: { a: 1 }, default: 2 },
      );
      const report = validate(files);
      expect(report.errors.map((e) => [e.code, e.path])).toContainEqual([
        'library.containerFieldUnknown',
        'weight',
      ]);
    });

    it('a field the root weight cites and the type does not declare is an error at weight', () => {
      const report = validate(weighted('nope'));
      expect(report.errors.map(brief)).toContainEqual([
        'error',
        'components/mini-button.json',
        'weight.$field',
        'the drawing uses the field "nope", which the type "mini-button" does not declare',
      ]);
    });
  });

  describe('root sizing (#2921)', () => {
    const sized = (field: string) =>
      patch(
        patch(miniPackage(), 'components/mini-button.json', ['formatVersion'], 4),
        'components/mini-button.json',
        ['sizing'],
        { width: { $field: field } },
      );
    const withField = (files: LibraryFile[], field: Record<string, unknown>) => {
      const spec = JSON.parse(files.find((f) => f.path === SPEC)?.text ?? '{}') as {
        layers: { annotationTypes: { fields: unknown[] }[] }[];
      };
      const fields = spec.layers[0]?.annotationTypes[0]?.fields ?? [];
      return patch(files, SPEC, [...TYPE0, 'fields'], [...fields, field]);
    };
    const unusedKeys = (files: readonly LibraryFile[]) =>
      validate(files)
        .warnings.filter((w) => w.code === 'library.fieldUnused')
        .map((w) => w.params?.key);

    it('a field that only the root sizing reads is used: no library.fieldUnused', () => {
      const files = withField(sized('share'), { key: 'share', type: 'number' });
      expect(validate(files).errors).toEqual([]);
      expect(unusedKeys(files)).not.toContain('share');
    });

    it('a field the root sizing cites and the type does not declare is an error at sizing.width.$field', () => {
      expect(validate(sized('nope')).errors.map(brief)).toContainEqual([
        'error',
        'components/mini-button.json',
        'sizing.width.$field',
        'the drawing uses the field "nope", which the type "mini-button" does not declare',
      ]);
    });

    it('a codeOnly field that the root sizing reads gives library.codeOnlyDrawn', () => {
      let files = withField(sized('share'), {
        key: 'share',
        type: 'number',
        codeOnly: true,
      });
      files = patch(files, SPEC, ['formatVersion'], 24);
      files = patch(files, SPEC, ['origins'], undefined);
      files = patch(
        files,
        SPEC,
        [...TYPE0, 'examples'],
        [
          { name: 'Primary', values: { label: 'Save', variant: 'primary' } },
          { name: 'Text', values: { label: 'Cancel', variant: 'text' } },
        ],
      );
      const report = validate(files);
      expect(report.errors).toEqual([]);
      expect(
        report.warnings.find((w) => w.code === 'library.codeOnlyDrawn')?.params?.key,
      ).toBe('share');
    });
  });

  describe('codeOnly (specialization formatVersion 24)', () => {
    const fieldsAt = ['layers', 0, 'annotationTypes', 0, 'fields'] as const;
    /** The mini package at 24: from 22 on `origins` and a `system` + `file` example are gone (plain sources). */
    const v24 = (files: LibraryFile[]): LibraryFile[] => {
      let out = patch(files, SPEC, ['formatVersion'], 24);
      out = patch(out, SPEC, ['origins'], undefined);
      return patch(
        out,
        SPEC,
        [...TYPE0, 'examples'],
        [
          { name: 'Primary', values: { label: 'Save', variant: 'primary' } },
          { name: 'Text', values: { label: 'Cancel', variant: 'text' } },
        ],
      );
    };
    const withMask = (
      codeOnly: boolean | undefined,
      extra: Record<string, unknown> = {},
    ) => {
      const base = miniPackage();
      const type = (
        JSON.parse(base[0]?.text ?? '{}') as {
          layers: { annotationTypes: { fields: unknown[] }[] }[];
        }
      ).layers[0]?.annotationTypes[0];
      const mask = {
        key: 'mask',
        type: 'string',
        ...(codeOnly === undefined ? {} : { codeOnly }),
        ...extra,
      };
      return v24(patch(base, SPEC, [...fieldsAt], [...(type?.fields ?? []), mask]));
    };
    const unusedKeys = (files: readonly LibraryFile[]) =>
      validate(files)
        .warnings.filter((w) => w.code === 'library.fieldUnused')
        .map((w) => w.message.match(/the field "(\w+)"/)?.[1]);

    it('a codeOnly field that the drawing does not use gives no library.fieldUnused', () => {
      const report = validate(withMask(true));
      expect(report.errors).toEqual([]);
      expect(unusedKeys(withMask(true))).not.toContain('mask');
      expect(report.warnings.map((w) => w.code)).not.toContain('library.codeOnlyDrawn');
    });

    const withCoded = (codeOnly: boolean | undefined, formatVersion?: number) => {
      let files = withMask(codeOnly);
      files = patch(files, SPEC, ['platforms'], [{ id: 'web', name: 'Web' }]);
      files = patch(files, SPEC, [...TYPE0, 'code'], {
        web: { symbol: 'MiniButton', params: { mask: 'm' } },
      });
      return formatVersion === undefined
        ? files
        : patch(files, SPEC, ['formatVersion'], formatVersion);
    };
    const codesFor = (files: readonly LibraryFile[], key: string) =>
      validate(files)
        .warnings.filter((w) => w.params?.key === key)
        .map((w) => w.code);

    it('a coded, undrawn field warns library.fieldOnlyInCode; codeOnly silences it', () => {
      expect(codesFor(withCoded(undefined), 'mask')).toEqual(['library.fieldOnlyInCode']);
      expect(codesFor(withCoded(false), 'mask')).toEqual(['library.fieldOnlyInCode']);
      expect(codesFor(withCoded(true), 'mask')).toEqual([]);
    });

    it('a coded, undrawn field warns at formatVersion 9 as well as at 24', () => {
      // The base package at its own version (9), with the same extra coded field.
      const base = miniPackage();
      const fields = (
        JSON.parse(base[0]?.text ?? '{}') as {
          layers: { annotationTypes: { fields: unknown[] }[] }[];
        }
      ).layers[0]?.annotationTypes[0]?.fields;
      let files = patch(
        base,
        SPEC,
        [...fieldsAt],
        [...(fields ?? []), { key: 'mask', type: 'string' }],
      );
      files = patch(files, SPEC, ['platforms'], [{ id: 'web', name: 'Web' }]);
      files = patch(files, SPEC, [...TYPE0, 'code'], {
        web: { symbol: 'MiniButton', params: { mask: 'm' } },
      });
      const report = validate(files);
      expect(report.errors).toEqual([]);
      expect(codesFor(files, 'mask')).toEqual(['library.fieldOnlyInCode']);
    });

    it('the same field without codeOnly still warns', () => {
      expect(unusedKeys(withMask(undefined))).toContain('mask');
      expect(unusedKeys(withMask(false))).toContain('mask');
    });

    it('a codeOnly field that the drawing uses gives library.codeOnlyDrawn, with the exact text', () => {
      // `label` is drawn by the component.
      const files = patch(v24(miniPackage()), SPEC, [...fieldsAt, 0, 'codeOnly'], true);
      const report = validate(files);
      expect(report.errors).toEqual([]);
      expect(report.warnings.map(brief)).toContainEqual([
        'warning',
        SPEC,
        'layers[0].annotationTypes[0].fields[0]',
        'the field "label" of the type "mini-button" is marked codeOnly but the drawing of the component components/mini-button.json uses it',
      ]);
      expect(
        report.warnings.find((w) => w.code === 'library.codeOnlyDrawn')?.params,
      ).toEqual({
        key: 'label',
        typeId: 'mini-button',
        path: 'components/mini-button.json',
      });
    });
  });

  it('declared slot that does not exist in the component (and component without a slot)', () => {
    const wrongName = patch(
      miniPackage(),
      SPEC,
      [...TYPE1, 'sources', 0, 'slot'],
      'items',
    );
    expect(validate(wrongName).errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'layers[0].annotationTypes[1].sources[0].slot',
        'the slot of the component components/mini-card.json is "content", not "items"',
      ],
    ]);
    const noSlot = patch(
      miniPackage(),
      SPEC,
      [...TYPE0, 'sources', 0, 'slot'],
      'content',
    );
    expect(validate(noSlot).errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'layers[0].annotationTypes[0].sources[0].slot',
        'the component components/mini-button.json has no slot',
      ],
    ]);
  });

  it('external example with a missing file', () => {
    const report = validate(without(miniPackage(), 'examples/button.sdui.json'));
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'layers[0].annotationTypes[0].examples[2].file',
        'file not found: examples/button.sdui.json',
      ],
    ]);
  });

  it('external example with invalid JSON, also in the example screen of the origin', () => {
    const files = withText(
      withText(miniPackage(), 'examples/button.sdui.json', '{"type": '),
      'examples/home.sdui.json',
      'not json',
    );
    const report = validate(files);
    expect(report.errors.map((e) => [e.file, e.path])).toEqual([
      ['examples/button.sdui.json', ''],
      ['examples/home.sdui.json', ''],
    ]);
    expect(report.errors.every((e) => e.message.startsWith('invalid JSON'))).toBe(true);
  });

  it('example screen of the origin with a missing file', () => {
    const report = validate(without(miniPackage(), 'examples/home.sdui.json'));
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'origins[0].examples[0].file',
        'file not found: examples/home.sdui.json',
      ],
    ]);
  });

  it('a declared font without the file is a warning, not an error', () => {
    const report = validate(without(miniPackage(), 'fonts/Roboto-Medium.ttf'));
    expect(report.ok).toBe(true);
    expect(report.warnings.map(brief)).toEqual([
      [
        'warning',
        SPEC,
        'fonts[0].file',
        'file of the font "Roboto" not found: fonts/Roboto-Medium.ttf; the drawing uses the system font',
      ],
    ]);
  });

  it('scrim that is not a type', () => {
    const files = patch(miniPackage(), SPEC, ['origins', 0, 'screen', 'roots', 1], {
      path: 'modal',
      anchor: 'bottom',
      scrim: 'does-not-exist',
    });
    expect(validate(files).errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'origins[0].screen.roots[1].scrim',
        'the type "does-not-exist" does not exist in the specialization',
      ],
    ]);
  });

  it('two types in the same component file: warning on the second; fields of the file that the other type does not have: error', () => {
    const files = patch(
      miniPackage(),
      SPEC,
      [...TYPE1, 'component'],
      'components/mini-button.json',
    );
    const report = validate(files, { level: 2 });
    expect(report.warnings.map(brief)).toContainEqual([
      'warning',
      SPEC,
      'layers[0].annotationTypes[1].component',
      'the file components/mini-button.json is already the component of the type "mini-button"',
    ]);
    // The card declares neither `label` nor `variant`, which the button drawing uses (and the button does not
    // have the slot that the card declares).
    expect(report.errors.map((e) => [e.file, e.path, e.message])).toEqual([
      [
        SPEC,
        'layers[0].annotationTypes[1].sources[0].slot',
        'the component components/mini-button.json has no slot',
      ],
      [
        'components/mini-button.json',
        'template.children[0].text.$field',
        'the drawing uses the field "label", which the type "mini-card" does not declare',
      ],
      [
        'components/mini-button.json',
        'template.fill.$switch',
        'the drawing uses the field "variant", which the type "mini-card" does not declare',
      ],
    ]);
  });

  it('a preview field that the type does not have is a warning on the component', () => {
    const files = patch(
      miniPackage(),
      'components/mini-card.json',
      ['preview', 'subtitle'],
      'x',
    );
    expect(validate(files).warnings.map(brief)).toEqual([
      [
        'warning',
        'components/mini-card.json',
        'preview.subtitle',
        'the type "mini-card" has no field "subtitle"',
      ],
    ]);
  });
});

describe('validateLibrary: version contract (previous)', () => {
  const TYPE2 = ['layers', 0, 'annotationTypes', 2] as const;

  /**
   * The previous version of the package: `mini` with a third type without a component, `mini-note`, which
   * has the field `legacy` and the table `rows` of two columns.
   */
  function previousSpec(version = 1, note = true): Spec {
    const old: unknown = structuredClone(SPEC_JSON);
    setIn(old, ['version'], version);
    if (note) {
      setIn(old, TYPE2, {
        id: 'mini-note',
        name: 'Note',
        fields: [
          { key: 'legacy', type: 'string' },
          {
            key: 'rows',
            type: 'table',
            columns: [
              { key: 'a', type: 'string' },
              { key: 'b', type: 'string' },
            ],
          },
        ],
      });
    }
    const parsed = parseSpec(old);
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    return parsed.spec;
  }

  /** The new package: `mini-note` without the field `legacy` and without the column `b` (two breaks). */
  function nextPackage(): LibraryFile[] {
    return patch(miniPackage(), SPEC, TYPE2, {
      id: 'mini-note',
      name: 'Note',
      fields: [{ key: 'rows', type: 'table', columns: [{ key: 'a', type: 'string' }] }],
    });
  }

  it('without previous the contract does not run', () => {
    expect(validate(nextPackage()).issues).toEqual([]);
  });

  it('a break without a migration is an error, with the message and the path of the break', () => {
    const report = validate(nextPackage(), { previous: previousSpec() });
    expect(report.ok).toBe(false);
    expect(report.errors.map((e) => [e.file, e.path])).toEqual([
      [SPEC, 'layers[0].annotationTypes[2].fields[0]'],
      [SPEC, 'layers[0].annotationTypes[2].fields[1].columns[1]'],
    ]);
    expect(report.errors[0]?.message).toContain('"legacy"');
    expect(report.errors[0]?.message).toContain('remove-field');
    expect(report.errors[1]?.message).toContain('"b"');
  });

  it('a declared migration covers the break, including the table column (table.column)', () => {
    const files = patch(
      nextPackage(),
      SPEC,
      ['migrations'],
      [
        {
          from: 1,
          to: 2,
          steps: [
            { op: 'remove-field', type: 'mini-note', field: 'legacy' },
            { op: 'remove-field', type: 'mini-note', field: 'rows.b' },
          ],
        },
      ],
    );
    const report = validate(files, { previous: previousSpec() });
    expect(report.issues.map(brief)).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it('a version that did not grow is an error', () => {
    const report = validate(miniPackage(), { previous: previousSpec(2, false) });
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'version',
        'the version did not grow: the previous one is 2 and this one is 2',
      ],
    ]);
  });

  it('a previous version of another specialization is an error and compares nothing else', () => {
    const other: unknown = structuredClone(SPEC_JSON);
    setIn(other, ['id'], 'other');
    setIn(other, ['version'], 1);
    const parsed = parseSpec(other);
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    const report = validate(nextPackage(), { previous: parsed.spec });
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'id',
        'the previous version is of the specialization "other", not "mini"',
      ],
    ]);
  });

  it('a migration step that cites what did not exist in the previous version is a warning', () => {
    const files = patch(
      nextPackage(),
      SPEC,
      ['migrations'],
      [
        {
          from: 1,
          to: 2,
          steps: [
            { op: 'remove-field', type: 'mini-note', field: 'legacy' },
            { op: 'remove-field', type: 'mini-note', field: 'rows.b' },
            { op: 'remove-type', type: 'ghost', mode: 'delete' },
            { op: 'rename-field', type: 'mini-note', from: 'vanished', to: 'rows' },
          ],
        },
      ],
    );
    const report = validate(files, { previous: previousSpec() });
    expect(report.ok).toBe(true);
    expect(report.warnings.map(brief)).toEqual([
      [
        'warning',
        SPEC,
        'migrations[0].steps[2].type',
        'the type "ghost" did not exist in version 1',
      ],
      [
        'warning',
        SPEC,
        'migrations[0].steps[3].from',
        'the field "vanished" of the type "mini-note" did not exist in version 1',
      ],
    ]);
  });

  describe('add-field (specialization formatVersion 24)', () => {
    /** `nextPackage` at 24 (from 22 on `origins` are gone and the examples carry plain values) with these steps in 1 → 2. */
    function withSteps(...steps: unknown[]): LibraryFile[] {
      let files = patch(nextPackage(), SPEC, ['formatVersion'], 24);
      files = patch(files, SPEC, ['origins'], undefined);
      files = patch(
        files,
        SPEC,
        [...TYPE0, 'examples'],
        [
          { name: 'Primary', values: { label: 'Save', variant: 'primary' } },
          { name: 'Text', values: { label: 'Cancel', variant: 'text' } },
        ],
      );
      // `legacy` stays in the new version (the previous one has it too); `rows.b` is the break the steps cover.
      files = patch(files, SPEC, [...TYPE2, 'fields', 1], {
        key: 'legacy',
        type: 'string',
      });
      return patch(files, SPEC, ['migrations'], [{ from: 1, to: 2, steps }]);
    }
    const drop = { op: 'remove-field', type: 'mini-note', field: 'rows.b' };
    const add = { op: 'add-field', type: 'mini-note', field: 'legacy' };
    const FIELD_PATH = 'migrations[0].steps[1].field';
    /** The contract warnings of the report (the other warnings of the shortened package are not the subject). */
    const contract = (report: ReturnType<typeof validate>) =>
      report.warnings.filter((w) => w.code === 'library.fieldAlreadyInVersion');

    it('an add-field of a field that already exists in the previous version is a warning, at the field', () => {
      const report = validate(withSteps(drop, add), { previous: previousSpec() });
      expect(report.errors.map(brief)).toEqual([]);
      expect(contract(report).map(brief)).toEqual([
        [
          'warning',
          SPEC,
          FIELD_PATH,
          'the field "legacy" of the type "mini-note" already exists in version 1; add-field is for a field that enters or comes back (remove it first to clear its old values)',
        ],
      ]);
      expect(contract(report)[0]?.params).toEqual({
        key: 'legacy',
        typeId: 'mini-note',
        version: 1,
      });
    });

    it('with an earlier remove-field of it in the same migration there is nothing', () => {
      const clear = { op: 'remove-field', type: 'mini-note', field: 'legacy' };
      const report = validate(withSteps(drop, clear, { ...add }), {
        previous: previousSpec(),
      });
      expect(report.errors).toEqual([]);
      expect(contract(report)).toEqual([]);
    });

    it('an add-field after a rename-field away from the same name gives nothing', () => {
      let files = withSteps(
        drop,
        { op: 'rename-field', type: 'mini-note', from: 'legacy', to: 'x' },
        add,
      );
      files = patch(files, SPEC, [...TYPE2, 'fields', 2], { key: 'x', type: 'string' });
      const report = validate(files, { previous: previousSpec() });
      expect(contract(report)).toEqual([]);
    });

    it('an add-field of a field that is new in this version gives nothing', () => {
      let files = withSteps(drop, { op: 'add-field', type: 'mini-note', field: 'fresh' });
      files = patch(files, SPEC, [...TYPE2, 'fields', 2], {
        key: 'fresh',
        type: 'string',
      });
      const report = validate(files, { previous: previousSpec() });
      expect(report.errors).toEqual([]);
      expect(contract(report)).toEqual([]);
    });

    it('an add-field of a type that is new in this version gives nothing', () => {
      let files = withSteps(drop, { op: 'add-field', type: 'mini-new', field: 'x' });
      files = patch(files, SPEC, ['layers', 0, 'annotationTypes', 3], {
        id: 'mini-new',
        name: 'New',
        fields: [{ key: 'x', type: 'string' }],
      });
      const report = validate(files, { previous: previousSpec() });
      expect(contract(report)).toEqual([]);
    });

    it('the column of a table: add-field table.column of a column the previous version has', () => {
      const clearCol = { op: 'remove-field', type: 'mini-note', field: 'rows.b' };
      let files = withSteps(clearCol, {
        op: 'add-field',
        type: 'mini-note',
        field: 'rows.a',
      });
      files = patch(
        files,
        SPEC,
        [...TYPE2, 'fields', 0, 'columns'],
        [{ key: 'a', type: 'string' }],
      );
      const report = validate(files, { previous: previousSpec() });
      expect(contract(report).map((w) => w.path)).toEqual([FIELD_PATH]);
    });
  });
});

/** The button of the mini package with (initial and minimum) size of 20×40: the content does not fit. */
function tinyButton(files: readonly LibraryFile[]): LibraryFile[] {
  const box = { width: 20, height: 40 };
  return patch(
    patch(files, 'components/mini-button.json', ['minSize'], box),
    'components/mini-button.json',
    ['size'],
    box,
  );
}

describe('validateLibrary: level 3 (drawing proof)', () => {
  it('content that does not fit becomes a warning (approximate), with the case and the size', () => {
    const report = validate(tinyButton(miniPackage()));
    expect(report.ok).toBe(true);
    // The preview and the two value examples, at the initial size.
    expect(report.warnings.map(brief)).toEqual([
      [
        'warning',
        'components/mini-button.json',
        'preview',
        'type "mini-button", the preview, initial size 20×40: content larger than the box: button (approximate)',
      ],
      [
        'warning',
        SPEC,
        'layers[0].annotationTypes[0].examples[0]',
        'type "mini-button", the example "Primary", initial size 20×40: content larger than the box: button (approximate)',
      ],
      [
        'warning',
        SPEC,
        'layers[0].annotationTypes[0].examples[1]',
        'type "mini-button", the example "Text", initial size 20×40: content larger than the box: button (approximate)',
      ],
    ]);
  });

  it('the minimum size is not drawn: content that only does not fit in it does not warn', () => {
    const files = patch(miniPackage(), 'components/mini-button.json', ['minSize'], {
      width: 20,
      height: 40,
    });
    const report = validate(files);
    expect(report.ok).toBe(true);
    expect(
      report.warnings.map((w) => w.message).filter((m) => m.includes('minimum')),
    ).toEqual([]);
  });

  it('external system example: unknown property and a type without an annotation type are warnings', () => {
    const node = {
      type: 'Button',
      props: { text: 'Save', style: 'text', color: 'red' },
      children: [{ type: 'Unknown' }],
    };
    const report = validate(
      withText(miniPackage(), 'examples/button.sdui.json', json(node)),
    );
    expect(report.ok).toBe(true);
    expect(report.warnings.map((w) => [w.file, w.path])).toEqual([
      [SPEC, 'layers[0].annotationTypes[0].examples[2].file'],
      [SPEC, 'layers[0].annotationTypes[0].examples[2].file'],
    ]);
    expect(report.warnings[0]?.message).toBe(
      'example "SDUI node" of the system "sdui": props.color: unknown property in Button',
    );
    expect(report.warnings[1]?.message).toContain(
      'external type without an annotation type: Unknown',
    );
  });

  it('external system example that belongs to another type: warning', () => {
    const report = validate(
      withText(
        miniPackage(),
        'examples/button.sdui.json',
        json({ type: 'Card', props: { title: 'x' } }),
      ),
    );
    expect(report.warnings.map(brief)).toEqual([
      [
        'warning',
        SPEC,
        'layers[0].annotationTypes[0].examples[2].file',
        'example "SDUI node" of the system "sdui": the node matches the type "mini-card", not "mini-button"',
      ],
    ]);
  });

  it('example screen of the origin that the declaration does not read is an error', () => {
    const report = validate(
      withText(miniPackage(), 'examples/home.sdui.json', json({ screen: {} })),
    );
    expect(report.errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'origins[0].examples[0].file',
        'example screen "Home" of the system "sdui": screen width missing or invalid (screen.width)',
      ],
    ]);
  });

  it('example screen of the origin with an unknown property: warning', () => {
    const home = structuredClone(HOME_JSON);
    Reflect.set(Object(home.content.children[0]?.props), 'extra', 1);
    const report = validate(
      withText(miniPackage(), 'examples/home.sdui.json', json(home)),
    );
    expect(report.ok).toBe(true);
    expect(report.warnings.map(brief)).toEqual([
      [
        'warning',
        SPEC,
        'origins[0].examples[0].file',
        'example screen "Home" of the system "sdui": content.children[0].props.extra: unknown property in Button',
      ],
    ]);
  });
});

describe('validateLibrary: level by level', () => {
  /** One problem per level: component file (1), slot (2) and content that does not fit (3). */
  function brokenAtEveryLevel(): LibraryFile[] {
    let files = patch(miniPackage(), 'components/mini-card.json', ['formatVersion'], 9);
    files = patch(files, SPEC, [...TYPE0, 'sources', 0, 'slot'], 'content');
    return tinyButton(files);
  }

  it('level 1 only produces level 1 issues', () => {
    const report = validate(brokenAtEveryLevel(), { level: 1 });
    expect(report.errors.map((e) => [e.file, e.path])).toEqual([
      ['components/mini-card.json', 'formatVersion'],
    ]);
    expect(report.warnings).toEqual([]);
    expect(report.summary.level).toBe(1);
    expect(report.summary.types).toBe(2); // the summary counts the package even when stopping at level 1
  });

  it('level 2 adds level 2 and does not reach 3', () => {
    const report = validate(brokenAtEveryLevel(), { level: 2 });
    expect(report.issues.map((i) => [i.severity, i.file])).toEqual([
      ['error', 'components/mini-card.json'],
      ['error', SPEC],
    ]);
    expect(report.summary.level).toBe(2);
  });

  it('level 3 (default) keeps the order: level 1, then 2, then 3', () => {
    const report = validate(brokenAtEveryLevel());
    expect(report.summary.level).toBe(3);
    expect(report.issues.map((i) => [i.severity, i.file])).toEqual([
      ['error', 'components/mini-card.json'], // 1: invalid component
      ['error', SPEC], // 2: slot that the component does not have
      ['warning', 'components/mini-button.json'], // 3: preview at the initial size
      ['warning', SPEC], // 3: example "Primary"
      ['warning', SPEC], // 3: example "Text"
      ['warning', SPEC], // 3: the example screen of the origin uses the card, which has no component
    ]);
    expect(report.errors).toHaveLength(2);
    expect(report.warnings).toHaveLength(4);
    expect(report.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------
// Whole Material 3 (in memory; the package in examples/ is checked by another test)
// ---------------------------------------------------------------------------------------

describe('validateLibrary: Material 3', () => {
  const SDUI_SCREEN = readFileSync(
    join(__dirname, '../../viewer/samples/settings.sdui.json'),
    'utf8',
  );

  const m3Files = (fonts: boolean): LibraryFile[] => [
    ...M3_FILES.map((f) => ({ path: f.path, text: f.text })),
    ...(fonts
      ? [
          { path: 'fonts/Roboto-Regular.ttf', binary: true },
          { path: 'fonts/Roboto-Medium.ttf', binary: true },
        ]
      : []),
  ];

  it('zero errors; the warnings are the ones the test lists', () => {
    const report = validate(m3Files(true));
    expect(report.errors.map(brief)).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary).toMatchObject({
      level: 3,
      types: 15,
      components: 15,
      fonts: 2,
    });
    // No preview cites a field that the type does not have: the validator flagged this in the containers
    // (padding in Box, alignment and arrangement in Row and Column) and Material 3 was fixed.
    const previews = report.warnings
      .filter((w) => w.path.startsWith('preview.'))
      .map((w) => `${w.file}:${w.path}`);
    expect(previews).toEqual([]);
    // The minimum size is not drawn: no content larger than the box warning on it.
    const drawing = report.warnings.filter((w) => w.message.endsWith('(approximate)'));
    expect(drawing.every((w) => w.message.includes('initial size'))).toBe(true);
    // The SDUI example screen is in the test package, but M3_SPEC does not declare it.
    const others = report.warnings.filter(
      (w) => !w.path.startsWith('preview.') && !w.message.endsWith('(approximate)'),
    );
    expect(others.map(brief)).toEqual([]);
  });

  it('without the font files: one warning per font, no error', () => {
    const report = validate(m3Files(false), { level: 2 });
    expect(report.errors).toEqual([]);
    expect(
      report.warnings.filter((w) => w.path.startsWith('fonts[')).map((w) => w.path),
    ).toEqual(['fonts[0].file', 'fonts[1].file']);
  });

  it('with the SDUI example screen declared in the origin: no error, and the loose file warning goes away', () => {
    const files = [
      ...patch(
        m3Files(true),
        'material3.spec.json',
        ['origins', 0, 'examples'],
        [{ name: 'Settings', file: 'examples/settings.sdui.json' }],
      ),
      { path: 'examples/settings.sdui.json', text: SDUI_SCREEN },
    ];
    const report = validate(files);
    expect(report.errors.map(brief)).toEqual([]);
    const screen = report.warnings.filter((w) => w.path.startsWith('origins['));
    expect(screen.map(brief)).toEqual([]);
    expect(report.summary.examples).toBe(1);
  });

  it('the SDUI example screen outside the origin is just an unreferenced file (warning)', () => {
    const files = [
      ...m3Files(true),
      { path: 'examples/settings.sdui.json', text: SDUI_SCREEN },
    ];
    const report = validate(files, { level: 1 });
    expect(report.errors).toEqual([]);
    expect(report.warnings.map(brief)).toEqual([
      [
        'warning',
        'examples/settings.sdui.json',
        '',
        'file not referenced by the specialization',
      ],
    ]);
  });
});

// ---------------------------------------------------------------------------------------
// fileFormats (formatVersion 20, stage #1923 FP1): level 1 checks the declared files
// ---------------------------------------------------------------------------------------

describe('validateLibrary: fileFormats (formatVersion 20)', () => {
  const FORMATS = [
    {
      id: 'csv',
      name: 'CSV',
      extension: 'csv',
      plugin: 'plugins/csv.js',
      contract: 1,
      examples: [
        { name: 'Small', file: 'examples/small.csv' },
        { name: 'Generated', input: 'examples/in.json', file: 'examples/out.csv' },
      ],
    },
  ];
  const PLUGIN = 'export function parse() { return []; }\n';

  function v20Package(): LibraryFile[] {
    let files: LibraryFile[] = patch(miniPackage(), SPEC, ['formatVersion'], 20);
    files = patch(files, SPEC, ['fileFormats'], FORMATS);
    return [
      ...files,
      { path: 'plugins/csv.js', text: PLUGIN },
      { path: 'examples/small.csv', binary: true },
      { path: 'examples/in.json', text: '{}' },
      { path: 'examples/out.csv', binary: true },
    ];
  }

  it('a package with the plugin, the examples and the input present has no error', () => {
    const report = validate(v20Package(), { level: 1 });
    expect(report.errors.map(brief)).toEqual([]);
    expect(report.warnings.map(brief)).toEqual([]);
  });

  it('a missing plugin is a file not found at fileFormats[i].plugin', () => {
    const report = validate(without(v20Package(), 'plugins/csv.js'), { level: 1 });
    expect(report.errors.map(brief)).toEqual([
      ['error', SPEC, 'fileFormats[0].plugin', 'file not found: plugins/csv.js'],
    ]);
  });

  it('a missing example file and a missing input are errors at their own paths', () => {
    const files = without(
      without(v20Package(), 'examples/small.csv'),
      'examples/in.json',
    );
    expect(validate(files, { level: 1 }).errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'fileFormats[0].examples[0].file',
        'file not found: examples/small.csv',
      ],
      [
        'error',
        SPEC,
        'fileFormats[0].examples[1].input',
        'file not found: examples/in.json',
      ],
    ]);
  });

  it('a plugin of exactly 1 MiB passes and one byte more is an error at the plugin path', () => {
    const exact = withText(v20Package(), 'plugins/csv.js', 'a'.repeat(1024 * 1024));
    expect(validate(exact, { level: 1 }).errors.map(brief)).toEqual([]);
    const big = withText(v20Package(), 'plugins/csv.js', 'a'.repeat(1024 * 1024 + 1));
    expect(validate(big, { level: 1 }).errors.map(brief)).toEqual([
      [
        'error',
        SPEC,
        'fileFormats[0].plugin',
        'the plugin is larger than 1048576 bytes (1048577 bytes)',
      ],
    ]);
  });

  it('the size counts bytes, not characters', () => {
    const text = '\u00e9'.repeat(600 * 1024);
    const report = validate(withText(v20Package(), 'plugins/csv.js', text), { level: 1 });
    expect(report.errors.map((e) => e.path)).toEqual(['fileFormats[0].plugin']);
  });

  it('a plugin that no format cites is a file not referenced (warning)', () => {
    const files = [...v20Package(), { path: 'plugins/other.js', text: PLUGIN }];
    expect(validate(files, { level: 1 }).warnings.map(brief)).toEqual([
      ['warning', 'plugins/other.js', '', 'file not referenced by the specialization'],
    ]);
  });

  it('a .js outside a version 20 specialization is ignored as before (no warning)', () => {
    const files = [...miniPackage(), { path: 'scripts/demo.js', text: PLUGIN }];
    const report = validate(files, { level: 1 });
    expect(report.warnings.map(brief)).toEqual([]);
  });

  it('a plugin whose content was not read is a notRead error, not a silent pass', () => {
    const files = v20Package().map((f) =>
      f.path === 'plugins/csv.js' ? { path: f.path, binary: true as const } : f,
    );
    expect(validate(files, { level: 1 }).errors.map(brief)).toEqual([
      [
        'error',
        'plugins/csv.js',
        '',
        'the file content was not read (expected the text)',
      ],
    ]);
  });

  it('a version 19 specialization with fileFormats stops at the parser error', () => {
    const files = patch(v20Package(), SPEC, ['formatVersion'], 19);
    expect(validate(files, { level: 1 }).errors.map(brief)).toEqual([
      ['error', SPEC, 'fileFormats', 'only allowed with formatVersion 20'],
    ]);
  });
});

describe('validateLibrary: notes (formatVersion 38, stage #4355)', () => {
  const NOTES = 'notes/card.md';
  const SPEC38 = 'notes.spec.json';
  const spec38 = (): unknown => ({
    format: 'mapping-spec',
    formatVersion: 38,
    id: 'notes',
    name: 'Notes',
    version: 1,
    catalogPage: { sections: ['notes', 'doc'], notesTitle: 'Usage guide' },
    layers: [
      {
        id: 'ui',
        name: 'UI',
        color: '#112233',
        annotationTypes: [{ id: 'card', name: 'Card', fields: [], notes: NOTES }],
      },
    ],
  });
  const notesPackage = (text: string | null = '# Usage\n\nUse it once per screen.\n') => {
    const files: LibraryFile[] = [{ path: SPEC38, text: json(spec38()) }];
    return text === null ? files : [...files, { path: NOTES, text }];
  };

  it('a package whose notes file exists is valid, with no unreferenced warning', () => {
    const report = validate(notesPackage(), { level: 1 });
    expect(report.errors.map(brief)).toEqual([]);
    expect(report.warnings.map(brief)).toEqual([]);
  });

  it('a notes file that is missing is a file not found at the type notes', () => {
    const report = validate(notesPackage(null), { level: 1 });
    expect(report.errors.map(brief)).toEqual([
      ['error', SPEC38, 'layers[0].annotationTypes[0].notes', `file not found: ${NOTES}`],
    ]);
  });

  it('an empty notes file is the empty document warning, not an error', () => {
    const report = validate(notesPackage('  \n'), { level: 1 });
    expect(report.ok).toBe(true);
    expect(report.warnings.map(brief)).toEqual([
      ['warning', NOTES, '', 'empty document'],
    ]);
  });

  it('a notes file that no type cites is still an unreferenced file', () => {
    const files = [
      {
        path: SPEC38,
        text: json({
          ...(spec38() as object),
          catalogPage: undefined,
          layers: [
            {
              id: 'ui',
              name: 'UI',
              color: '#112233',
              annotationTypes: [{ id: 'card', name: 'Card', fields: [] }],
            },
          ],
        }),
      },
      { path: NOTES, text: '# x' },
    ];
    expect(validate(files, { level: 1 }).warnings.map(brief)).toContainEqual([
      'warning',
      NOTES,
      '',
      'file not referenced by the specialization',
    ]);
  });
});

describe('validateLibrary: malformed Catalog markdown blocks (stage #4355, FN3)', () => {
  const BAD = "# T\n\n> [!DON'T]\n> body\n";
  const SPEC_MD = 'md.spec.json';
  const spec = (): unknown => ({
    format: 'mapping-spec',
    formatVersion: 38,
    id: 'md',
    name: 'Md',
    version: 1,
    documents: [{ id: 'guide', name: 'Guide', doc: 'docs/guide.md' }],
    layers: [
      {
        id: 'ui',
        name: 'UI',
        color: '#112233',
        annotationTypes: [
          {
            id: 'card',
            name: 'Card',
            fields: [],
            doc: 'docs/card.md',
            notes: 'notes/card.md',
          },
        ],
      },
    ],
  });
  const pkg = (text: string): LibraryFile[] => [
    { path: SPEC_MD, text: json(spec()) },
    { path: 'docs/card.md', text },
    { path: 'notes/card.md', text },
    { path: 'docs/guide.md', text },
  ];

  it('doc, notes and a text library document each give one warning at their file; valid stays true', () => {
    const report = validate(pkg(BAD), { level: 1 });
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    const md = report.warnings.filter((w) => w.code === 'library.mdCallout');
    expect(md.map((w) => [w.file, w.path]).sort()).toEqual([
      ['docs/card.md', ''],
      ['docs/guide.md', ''],
      ['notes/card.md', ''],
    ]);
    expect(md[0]?.message).toBe(
      'line 3: unknown callout "[!DON\'T]"; use NOTE, TIP, IMPORTANT, WARNING, CAUTION, DO or DONT',
    );
  });

  it('a well formed package gives no markdown warning', () => {
    const report = validate(pkg('# T\n\n> [!NOTE]\n> ok\n'), { level: 1 });
    expect(report.warnings).toEqual([]);
  });

  it('an empty file is still only the empty document warning', () => {
    const report = validate(pkg('  \n'), { level: 1 });
    expect(new Set(report.warnings.map((w) => w.code))).toEqual(
      new Set(['library.emptyDoc']),
    );
  });
});
