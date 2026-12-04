import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { createServer } from '../../mcp/server';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// `plan_tokens_import` (stage #3088, FD2, decisions 8, 9 and 17): the preview of importing DTCG documents
// as the `tokens` of a library package. Read-only: the test writes what the tool returns (as the agent does)
// and validates it with `validate_library`.

const FIXTURES = 'tests/fixtures/dtcg';
let base: string;
let client: Client;

interface Reply {
  isError: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}

async function call(name: string, args: Record<string, unknown>): Promise<Reply> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { text: string }[])[0]!.text;
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    // a schema refusal is plain text
  }
  return { isError: result.isError === true, data };
}

/** The library's file, with the keys in an order the test can check (tokens in the middle). */
function library(formatVersion: number, tokens?: unknown): Record<string, unknown> {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 'lumen',
    name: 'Lumen',
    version: 1,
    ...(tokens === undefined ? {} : { tokens }),
    layers: [
      {
        id: 'ui',
        name: 'UI',
        color: '#112233',
        annotationTypes: [{ id: 'box', name: 'Box', fields: [] }],
      },
    ],
  };
}

function makeLibrary(name: string, spec: Record<string, unknown>): string {
  const dir = join(base, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'lumen.spec.json'), `${JSON.stringify(spec, null, 2)}\n`);
  return dir;
}

const tree = (): string[] =>
  readdirSync(base, { recursive: true, encoding: 'utf8' }).sort();
const text = (path: string): string => readFileSync(path, 'utf8');
const fixture = (name: string): unknown =>
  JSON.parse(text(join(FIXTURES, `${name}.tokens.json`)));

const FILES = [
  { file: 'dtcg/base.tokens.json' },
  { file: 'dtcg/light.tokens.json', axis: 'theme', entry: 'light' },
  { file: 'dtcg/dark.tokens.json', axis: 'theme', entry: 'dark' },
];

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-tokens-'));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'teste', version: '0' });
  await client.connect(clientSide);
});

beforeEach(() => {
  rmSync(base, { recursive: true, force: true });
  mkdirSync(base, { recursive: true });
  cpSync(FIXTURES, join(base, 'dtcg'), { recursive: true });
  makeLibrary('lib', library(23));
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

describe('plan_tokens_import: the import', () => {
  it('imports the three fixtures as one call and the written spec validates', async () => {
    const before = tree();
    const r = await call('plan_tokens_import', { path: 'lib', documents: FILES });
    expect(r.isError, JSON.stringify(r.data)).toBe(false);
    expect(r.data.tokens.axes).toEqual({ theme: ['light', 'dark'] });
    expect(r.data.problems).toEqual([]);
    expect(r.data.report.converted).toBe(27);
    expect(r.data.report.axes).toEqual({ added: ['theme'], rewritten: false });
    expect(r.data.report.renamed.map((x: { name: string }) => x.name)).toContain(
      'color-brand-on-brand-2',
    );
    expect(r.data.report.dropped.map((x: { path: string }) => x.path)).toEqual(
      expect.arrayContaining(['color.brand.wide', 'motion.quick', 'elevation.stack']),
    );
    expect(r.data.hint).toContain('nothing was written');
    expect(tree()).toEqual(before);

    writeFileSync(
      join(base, 'lib', 'lumen.spec.json'),
      JSON.stringify(r.data.spec, null, 2),
    );
    const valid = await call('validate_library', { path: 'lib' });
    expect(valid.isError, JSON.stringify(valid.data)).toBe(false);
    expect(valid.data.valid, JSON.stringify(valid.data)).toBe(true);
  });

  it('writes nothing: the specialization file is the same after the call', async () => {
    const file = join(base, 'lib', 'lumen.spec.json');
    const before = text(file);
    await call('plan_tokens_import', { path: 'lib', documents: FILES });
    expect(text(file)).toBe(before);
  });

  it('gives the same result by `file` and by `content`', async () => {
    const byFile = await call('plan_tokens_import', {
      path: 'lib',
      documents: [{ file: 'dtcg/base.tokens.json' }],
    });
    const byContent = await call('plan_tokens_import', {
      path: 'lib',
      documents: [{ content: fixture('base') }],
    });
    expect(byContent.isError, JSON.stringify(byContent.data)).toBe(false);
    expect(byContent.data.tokens).toEqual(byFile.data.tokens);
    expect(byContent.data.report).toEqual(byFile.data.report);
  });

  it('accepts the specialization file instead of the folder', async () => {
    const r = await call('plan_tokens_import', {
      path: 'lib/lumen.spec.json',
      documents: [{ file: 'dtcg/base.tokens.json' }],
    });
    expect(r.isError, JSON.stringify(r.data)).toBe(false);
  });

  it('changes only `tokens`: the other keys stay as written, in their place', async () => {
    const spec: Record<string, unknown> = {
      ...library(23, { values: { old: '#112233' } }),
      description: 'kept as written',
    };
    makeLibrary('lib2', spec);
    const r = await call('plan_tokens_import', {
      path: 'lib2',
      documents: [{ file: 'dtcg/base.tokens.json' }],
    });
    expect(r.isError, JSON.stringify(r.data)).toBe(false);
    const { tokens: written, ...rest } = r.data.spec;
    const { tokens: ignoredOld, ...before } = spec;
    expect(ignoredOld).toBeDefined();
    expect(rest).toEqual(before);
    expect(Object.keys(r.data.spec)).toEqual(Object.keys(spec));
    expect(Object.keys(written.values)[0]).toBe('old');
    expect(r.data.report.kept).toBe(1);
  });

  it('names a token by its path with `names: "path"`', async () => {
    const r = await call('plan_tokens_import', {
      path: 'lib',
      documents: [{ file: 'dtcg/base.tokens.json' }],
      names: 'path',
    });
    expect(r.isError, JSON.stringify(r.data)).toBe(false);
    expect(Object.keys(r.data.tokens.values)).toContain('color-brand-accent');
    expect(Object.keys(r.data.tokens.values)).not.toContain('accent');
  });

  it('replaces a token the library already has and reports it', async () => {
    makeLibrary('lib3', library(23, { values: { brand: '#000000' } }));
    const r = await call('plan_tokens_import', {
      path: 'lib3',
      documents: [{ file: 'dtcg/base.tokens.json' }],
    });
    expect(r.isError, JSON.stringify(r.data)).toBe(false);
    expect(r.data.report.replaced).toContain('brand');
    expect(r.data.tokens.values.brand).not.toBe('#000000');
  });
});

describe('plan_tokens_import: errors', () => {
  it('refuses a library below formatVersion 23, with the hint', async () => {
    makeLibrary('old', library(16));
    const r = await call('plan_tokens_import', {
      path: 'old',
      documents: [{ file: 'dtcg/base.tokens.json' }],
    });
    expect(r.isError).toBe(true);
    expect(r.data.error.code).toBe('invalid-spec');
    expect(r.data.error.hint).toContain('raise formatVersion to 23');
  });

  it('refuses a file that is not .json without reading it', async () => {
    writeFileSync(join(base, 'dtcg', 'tokens.js'), 'export const a = 1;');
    const r = await call('plan_tokens_import', {
      path: 'lib',
      documents: [{ file: 'dtcg/tokens.js' }],
    });
    expect(r.isError).toBe(true);
    expect(r.data.error.code).toBe('dtcg-invalid');
    expect(r.data.error.message).toContain('.json');
  });

  it('answers dtcg-invalid for a file that is not JSON, naming the document', async () => {
    writeFileSync(join(base, 'dtcg', 'broken.json'), '{ "a": ');
    const r = await call('plan_tokens_import', {
      path: 'lib',
      documents: [{ file: 'dtcg/broken.json' }],
    });
    expect(r.data.error.code).toBe('dtcg-invalid');
    expect(r.data.error.document).toBe('dtcg/broken.json');
  });

  it('answers dtcg-invalid with the path of a token that has no $value', async () => {
    const r = await call('plan_tokens_import', {
      path: 'lib',
      documents: [{ content: { color: { brand: { $type: 'color' } } } }],
    });
    expect(r.isError).toBe(true);
    expect(r.data.error.code).toBe('dtcg-invalid');
    expect(r.data.error.path).toBe('color.brand');
    expect(r.data.error.document).toBe('documents[0]');
  });

  it('answers dtcg-invalid for a value that is not a token or a group', async () => {
    const r = await call('plan_tokens_import', {
      path: 'lib',
      documents: [
        { content: { a: 1 } },
        { file: 'dtcg/base.tokens.json', axis: 'x', entry: 'y' },
      ],
    });
    expect(r.isError).toBe(true);
    expect(r.data.error.code).toBe('dtcg-invalid');
  });

  it.each([
    ['both file and content', [{ file: 'dtcg/base.tokens.json', content: {} }]],
    ['neither file nor content', [{}]],
    ['axis without entry', [{ file: 'dtcg/base.tokens.json', axis: 'theme' }]],
    ['entry without axis', [{ file: 'dtcg/base.tokens.json', entry: 'dark' }]],
    ['no document', []],
    ['more than 20 documents', Array.from({ length: 21 }, () => ({ content: {} }))],
  ])('refuses %s', async (_name, documents) => {
    const r = await call('plan_tokens_import', { path: 'lib', documents });
    expect(r.isError).toBe(true);
    if (typeof r.data !== 'string') expect(r.data.error.code).toBe('invalid-arguments');
  });

  it('refuses the same axis and entry twice', async () => {
    const doc = { file: 'dtcg/light.tokens.json', axis: 'theme', entry: 'light' };
    const r = await call('plan_tokens_import', { path: 'lib', documents: [doc, doc] });
    expect(r.data.error.code).toBe('invalid-arguments');
  });

  it('refuses an axis the library declares with other entries, naming both lists', async () => {
    makeLibrary('axes', library(23, { axes: { theme: ['day', 'night'] }, values: {} }));
    const r = await call('plan_tokens_import', { path: 'axes', documents: FILES });
    expect(r.data.error.code).toBe('invalid-arguments');
    expect(r.data.error.message).toContain('day');
    expect(r.data.error.message).toContain('light');
  });

  it('answers path-not-found for a package that does not exist', async () => {
    const r = await call('plan_tokens_import', {
      path: 'nothing',
      documents: [{ file: 'dtcg/base.tokens.json' }],
    });
    expect(r.isError).toBe(true);
  });

  it('refuses a file outside the roots', async () => {
    const r = await call('plan_tokens_import', {
      path: 'lib',
      documents: [{ file: '../outside.json' }],
    });
    expect(r.isError).toBe(true);
  });
});

// ---- `export_tokens` (FD3, decision 20) ---------------------------------------------------------------------

const LUMEN_TOKENS = {
  axes: { theme: ['light', 'dark'] },
  values: {
    brand: {
      $value: { $axis: 'theme', light: '#1F5FBF', dark: '#A9C7FF' },
      $description: 'The accent color.',
      $group: 'color',
    },
    'brand-soft': { $value: { $token: 'brand' }, $group: 'color' },
    gap: { $value: 8, $group: 'space' },
  },
};

/** A project that applies the copy of the library in its `specs/lumen/` (`project` + `specId`). */
function makeProject(name: string, spec: Record<string, unknown>): void {
  const dir = join(base, name);
  const specFile = 'specs/lumen/lumen.spec.json';
  mkdirSync(join(dir, 'specs/lumen'), { recursive: true });
  writeFileSync(join(dir, specFile), JSON.stringify(spec));
  const parsed = parseSpecText(JSON.stringify(spec));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed));
  let n = 0;
  let p = projectWithLayer({
    name,
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'Free',
      color: '#D32F2F',
    },
  });
  p = applySpecialization(p, parsed.spec, {
    newId: () => `dddddddd-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  });
  p = { ...p, specializations: p.specializations.map((s) => ({ ...s, file: specFile })) };
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
}

describe('export_tokens: the export', () => {
  it('by path with an axis: one file per entry, and it writes nothing', async () => {
    makeLibrary('lib', library(23, LUMEN_TOKENS));
    const before = tree();
    const r = await call('export_tokens', { path: 'lib', axis: 'theme' });
    expect(r.isError, JSON.stringify(r.data)).toBe(false);
    expect(
      r.data.files.map((f: { name: string; axis: string; entry: string }) => [
        f.name,
        f.axis,
        f.entry,
      ]),
    ).toEqual([
      ['lumen.light.tokens.json', 'theme', 'light'],
      ['lumen.dark.tokens.json', 'theme', 'dark'],
    ]);
    expect(r.data.files[0].document.color['brand-soft']).toEqual({
      $type: 'color',
      $value: '{color.brand}',
    });
    expect(r.data.files[1].document.color.brand.$value.hex).toBe('#a9c7ff');
    expect(r.data.report).toMatchObject({ exported: 3, resolved: [], leftOut: [] });
    expect(r.data.hint).toContain('nothing was written');
    expect(tree()).toEqual(before);
  });

  it('by project + specId it gives the same files as by path', async () => {
    makeLibrary('lib', library(23, LUMEN_TOKENS));
    makeProject('proj', library(23, LUMEN_TOKENS));
    const byPath = await call('export_tokens', { path: 'lib', axis: 'theme' });
    const byProject = await call('export_tokens', {
      project: 'proj',
      specId: 'lumen',
      axis: 'theme',
    });
    expect(byProject.isError, JSON.stringify(byProject.data)).toBe(false);
    expect(byProject.data.files).toEqual(byPath.data.files);
  });

  it('without an axis it gives one file at the selection', async () => {
    makeLibrary('lib', library(23, LUMEN_TOKENS));
    const r = await call('export_tokens', {
      path: 'lib',
      selection: { theme: 'dark' },
    });
    expect(r.data.files).toHaveLength(1);
    expect(r.data.files[0].name).toBe('lumen.tokens.json');
    expect(r.data.files[0].document.color.brand.$value.hex).toBe('#a9c7ff');
    expect(r.data.report.resolved).toEqual([
      { name: 'axis:theme', reason: expect.stringContaining('"dark"') },
    ]);
  });

  it('a library with no tokens gives one empty document and says so', async () => {
    makeLibrary('lib', library(23));
    const r = await call('export_tokens', { path: 'lib' });
    expect(r.isError).toBe(false);
    expect(r.data.files).toEqual([{ name: 'lumen.tokens.json', document: {} }]);
    expect(r.data.report.notes[0]).toContain('no tokens');
  });

  it('a library below formatVersion 23 says plan_tokens_import cannot read the files back', async () => {
    makeLibrary('old', library(16));
    const r = await call('export_tokens', { path: 'old' });
    expect(r.isError).toBe(false);
    expect(r.data.report.notes.join(' ')).toContain('formatVersion 16');
  });

  it('the files, written as the agent does, import back as the same tokens', async () => {
    makeLibrary('lib', library(23, LUMEN_TOKENS));
    makeLibrary('empty', library(23));
    const out = await call('export_tokens', { path: 'lib', axis: 'theme' });
    mkdirSync(join(base, 'out'));
    for (const file of out.data.files as { name: string; document: unknown }[]) {
      writeFileSync(join(base, 'out', file.name), JSON.stringify(file.document));
    }
    const back = await call('plan_tokens_import', {
      path: 'empty',
      documents: (out.data.files as { name: string; axis: string; entry: string }[]).map(
        (file) => ({ file: `out/${file.name}`, axis: file.axis, entry: file.entry }),
      ),
    });
    expect(back.isError, JSON.stringify(back.data)).toBe(false);
    expect(back.data.report.dropped).toEqual([]);
    expect(back.data.tokens.axes).toEqual(LUMEN_TOKENS.axes);
    const lower = (x: unknown): unknown => JSON.parse(JSON.stringify(x).toLowerCase());
    expect(lower(back.data.tokens.values)).toEqual(lower(LUMEN_TOKENS.values));
  });

  it('reports what the standard cannot keep, by name', async () => {
    makeLibrary(
      'lib',
      library(23, {
        values: {
          brand: '#336699',
          scrim: { $token: 'brand', alpha: 0.5 },
          old: { $value: 4, $notices: [{ kind: 'deprecated', message: 'use gap' }] },
        },
      }),
    );
    const r = await call('export_tokens', { path: 'lib' });
    expect(r.data.report.resolved.map((x: { name: string }) => x.name)).toEqual([
      'scrim',
    ]);
    expect(r.data.report.leftOut.map((x: { name: string }) => x.name)).toEqual(['old']);
  });
});

describe('export_tokens: errors', () => {
  it('an unknown axis is invalid-arguments with the declared ones', async () => {
    makeLibrary('lib', library(23, LUMEN_TOKENS));
    const r = await call('export_tokens', { path: 'lib', axis: 'density' });
    expect(r.isError).toBe(true);
    expect(r.data.error.code).toBe('invalid-arguments');
    expect(r.data.error.message).toContain('theme (light, dark)');
  });

  it('an unknown entry of the selection is invalid-arguments with the declared entries', async () => {
    makeLibrary('lib', library(23, LUMEN_TOKENS));
    const r = await call('export_tokens', { path: 'lib', selection: { theme: 'sepia' } });
    expect(r.isError).toBe(true);
    expect(r.data.error.code).toBe('invalid-arguments');
    expect(r.data.error.message).toContain('light, dark');
  });

  it('an axis on a library with no axes says it declares none', async () => {
    makeLibrary('lib', library(23));
    const r = await call('export_tokens', { path: 'lib', axis: 'theme' });
    expect(r.data.error.code).toBe('invalid-arguments');
    expect(r.data.error.message).toContain('no axes');
  });

  it('naming the library both ways, or neither, is invalid-arguments', async () => {
    makeLibrary('lib', library(23, LUMEN_TOKENS));
    makeProject('proj', library(23, LUMEN_TOKENS));
    for (const args of [
      { path: 'lib', project: 'proj', specId: 'lumen' },
      {},
      { project: 'proj' },
    ]) {
      const r = await call('export_tokens', args);
      expect(r.isError).toBe(true);
      expect(r.data.error.code).toBe('invalid-arguments');
    }
  });

  it('a specialization the project does not apply is not-found, and a missing path path-not-found', async () => {
    makeProject('proj', library(23, LUMEN_TOKENS));
    const absent = await call('export_tokens', { project: 'proj', specId: 'other' });
    expect(absent.data.error.code).toBe('not-found');
    const missing = await call('export_tokens', { path: 'nothing' });
    expect(missing.isError).toBe(true);
  });
});
