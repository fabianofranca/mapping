import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NO_MATCH_HINT, NO_USAGE_HINT, searchComponents } from '../../src/model';
import { libraryOf } from '../../mcp/componentSearch';
import type { PackageSource } from '../../mcp/library';
import { makeSpec } from '../model/componentSearch/support';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../support/screenLibraries';
import { acceptAllAndApply, errorOf, ok, propose } from './proposalSupport';
import { connect, type Connection } from './workspace';

// `search_components` (stage #3588, FC3, decisions 9, 13 and 14), through the MCP as an agent uses it: the
// arguments and their errors, the libraries in scope and what a library that lacks things still answers.
// The ranking itself is pinned on the two shared libraries of #3584 in
// `tests/model/componentSearch/fixtures.test.ts`.

type Json = Record<string, unknown>;

interface Match {
  type: string;
  name: string;
  layer: string;
  score: number;
  why: { words: string; in: string; weight: number }[];
  role?: { id: string; source: string };
  kind?: { id: string; source: string };
  emphasis?: Json;
  values?: Record<string, string>;
  when?: string;
  whenNot?: string;
  related?: string[];
  appliesIn?: Record<string, string[]>;
  slots: string[];
  required: string[];
  examples: number;
  hasDoc: boolean;
}

interface Sheet {
  path?: string;
  project?: string;
  specId?: string;
  types: { type: string; values?: Record<string, string> }[];
}

interface Library {
  sheet?: Sheet;
  spec: string;
  name: string;
  components: number;
  usage: { declared: number; of: number; missing: string[] };
  hint?: string;
}

interface Search {
  query?: string;
  interpreted: { words: string; reads?: Json[] }[];
  unmatched: string[];
  matches: Match[];
  more: number;
  libraries: Library[];
  hint?: string;
}

let root: string;
let mcp: Connection;
let counter = 0;

const UI = SCREEN_LIBRARIES[0] as ScreenLibrary;
const BLOCKS = SCREEN_LIBRARIES[1] as ScreenLibrary;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-search-components-'));
  mkdirSync(join(root, 'specializations'));
  for (const lib of SCREEN_LIBRARIES)
    cpSync(resolve(lib.dir), join(root, 'specializations', lib.id), { recursive: true });
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

const search = async (args: Json): Promise<Search> =>
  ok(await mcp.call<Search>('search_components', args));

const failure = async (args: Json) => errorOf(await mcp.call('search_components', args));

/** The applied libraries other than the `notes` one a new project always carries. */
const libraryIds = (result: Search) =>
  result.libraries.map((l) => l.spec).filter((id) => id !== 'notes');

const typesOf = (result: Search) => result.matches.map((m) => m.type);

/** A new project with the libraries applied in this order. */
async function projectWith(...ids: string[]): Promise<string> {
  const name = `search-${++counter}`;
  ok(await mcp.call('create_project', { path: `projetos/${name}`, name }));
  const proposed = await propose(
    mcp,
    name,
    ids.map((id) => ({ op: 'apply_specialization', file: `specializations/${id}` })),
  );
  expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
  const dir = join(root, 'projetos', name);
  acceptAllAndApply(dir, proposed.proposal.id);
  // The harness writes only the spec files; the session also writes the package files next to them.
  for (const id of ids)
    cpSync(join(root, 'specializations', id), join(dir, 'specs', id), {
      recursive: true,
      force: false,
    });
  return name;
}

/** A copy of a shared library folder under `specializations/<folder>`, with its spec edited in memory. */
function copyLibrary(
  lib: ScreenLibrary,
  folder: string,
  edit: (spec: Json) => void = () => undefined,
): string {
  const dir = join(root, 'specializations', folder);
  cpSync(resolve(lib.dir), dir, { recursive: true });
  const file = join(dir, lib.specFile);
  const spec = JSON.parse(readFileSync(file, 'utf8')) as Json;
  edit(spec);
  writeFileSync(file, JSON.stringify(spec, null, 2));
  return `specializations/${folder}`;
}

describe('the arguments (decision 13)', () => {
  it.each<[string, Json, string]>([
    [
      'path with project',
      { path: 'specializations/ui', project: 'x', query: 'tag' },
      '`path` cannot go with `project` or `specId`',
    ],
    [
      'path with specId',
      { path: 'specializations/ui', specId: 'ui', query: 'tag' },
      '`path` cannot go with `project` or `specId`',
    ],
    [
      'specId without project',
      { specId: 'ui', query: 'tag' },
      '`specId` needs `project`',
    ],
    [
      'neither project nor path',
      { query: 'tag' },
      'give `project` (every applied specialization, or one with `specId`) or `path`',
    ],
    [
      'neither query nor filter',
      { path: 'specializations/ui' },
      'give a `query` or at least one filter (`role`, `kind`, `emphasis`, `containerClasses` or `layer`)',
    ],
    [
      'a blank query',
      { path: 'specializations/ui', query: '   ' },
      '`query` is 1 to 200 characters',
    ],
    [
      'a query of 201 characters',
      { path: 'specializations/ui', query: 'a'.repeat(201) },
      '`query` is 1 to 200 characters',
    ],
    [
      'a query with more than 24 units',
      {
        path: 'specializations/ui',
        query: Array.from(
          { length: 25 },
          (_, i) => `xq${String.fromCharCode(97 + i)}`,
        ).join(' '),
      },
      '`query` has more than 24 words that carry meaning',
    ],
    [
      'limit 0',
      { path: 'specializations/ui', query: 'tag', limit: 0 },
      '`limit` is a whole number from 1 to 20',
    ],
    [
      'limit 21',
      { path: 'specializations/ui', query: 'tag', limit: 21 },
      '`limit` is a whole number from 1 to 20',
    ],
    [
      'limit 1.5',
      { path: 'specializations/ui', query: 'tag', limit: 1.5 },
      '`limit` is a whole number from 1 to 20',
    ],
  ])('%s is invalid-arguments', async (_name, args, message) => {
    const error = await failure(args);
    expect(error.code).toBe('invalid-arguments');
    expect(error.message).toBe(message);
  });

  it('an empty containerClasses is no filter', async () => {
    const error = await failure({ path: 'specializations/ui', containerClasses: {} });
    expect(error.code).toBe('invalid-arguments');
    expect(error.message).toContain('give a `query` or at least one filter');
  });

  it('a containerClasses set named like an object property filters nothing and does not crash', async () => {
    const result = await search({
      path: 'specializations/ui',
      query: 'tag',
      containerClasses: { constructor: 'compact' },
    });
    expect(typesOf(result)).toEqual(['ui/chip']);
  });

  it.each(['role', 'kind', 'emphasis'])(
    'an unknown %s is invalid-arguments with the valid ones in details.available',
    async (name) => {
      const error = await failure({ path: 'specializations/ui', [name]: 'nope' });
      expect(error.code).toBe('invalid-arguments');
      expect(error.message).toBe(`unknown ${name}: nope`);
      const available = error.available as string[];
      expect(available.length).toBeGreaterThan(0);
      expect(available).not.toContain('nope');
      if (name === 'emphasis') expect(available).toEqual(['high', 'medium', 'low']);
      if (name === 'role') expect(available).toContain('button');
      if (name === 'kind') expect(available).toContain('list-item');
    },
  );

  it('a specId that is not applied is not-found, listing the applied ones', async () => {
    const project = await projectWith('ui');
    const error = await failure({ project, specId: 'blocks', query: 'tag' });
    expect(error.code).toBe('not-found');
    expect(error.message).toBe('specialization not applied: blocks');
    expect(error.applied as string[]).toContain('ui');
    expect(error.applied as string[]).not.toContain('blocks');
  });
});

describe('a library by path (decision 14)', () => {
  it('ui: the first answer is the type to use, with why, when, values and what it needs', async () => {
    const result = await search({
      path: 'specializations/ui',
      query: 'the main action of the screen',
    });
    expect(result.query).toBe('the main action of the screen');
    expect(typesOf(result)).toEqual([
      'ui/floating-action',
      'ui/list-item',
      'ui/button',
      'ui/icon-button',
      'ui/app-bar',
    ]);
    expect(result.more).toBe(6);
    expect(result.unmatched).toEqual([]);
    expect(result.hint).toBeUndefined();
    const button = result.matches[2] as Match;
    expect(button).toMatchObject({
      name: 'Button',
      layer: 'controls',
      score: 9,
      role: { id: 'button', source: 'declared' },
      values: { variant: 'primary' },
      when: expect.any(String),
      whenNot: expect.any(String),
      related: ['floating-action', 'icon-button', 'link'],
      examples: 3,
      hasDoc: true,
    });
    expect(button.why.length).toBeGreaterThan(0);
    for (const why of button.why) expect(why.weight).toBeGreaterThan(0);
    expect(button.score).toBe(button.why.reduce((sum, w) => sum + w.weight, 0));
  });

  it('ui: every type declares usage and the coverage says so', async () => {
    const result = await search({ path: 'specializations/ui', query: 'tag' });
    expect(typesOf(result)).toEqual(['ui/chip']);
    expect(result.libraries).toEqual([
      {
        spec: 'ui',
        name: expect.any(String),
        components: 27,
        usage: { declared: 27, of: 27, missing: [] },
        sheet: { path: 'specializations/ui', types: [{ type: 'chip' }] },
      },
    ]);
  });

  it('blocks: a bare library answers, and its coverage says what to declare', async () => {
    const result = await search({
      path: 'specializations/blocks',
      query: 'the main action of the screen',
    });
    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.matches.every((m) => m.type.startsWith('blocks/'))).toBe(true);
    const [library] = result.libraries as [Library];
    expect(library.spec).toBe('blocks');
    expect(library.usage.declared).toBe(0);
    expect(library.usage.of).toBe(14);
    expect(library.usage.missing).toHaveLength(14);
    expect(library.hint).toBe(NO_USAGE_HINT);
    for (const match of result.matches) {
      expect(match.when).toBeUndefined();
      expect(match.whenNot).toBeUndefined();
      expect(match.related).toBeUndefined();
    }
  });

  it('a specialization file inside the roots is a library too', async () => {
    const result = await search({
      path: 'specializations/ui/ui.spec.json',
      query: 'loading indicator',
    });
    expect(typesOf(result)).toEqual(['ui/progress']);
  });

  it('filters without a query answer in file order with the score 0', async () => {
    const result = await search({
      path: 'specializations/ui',
      role: 'button',
      limit: 20,
    });
    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.matches.every((m) => m.score === 0 && m.why.length === 0)).toBe(true);
    expect(result.matches.every((m) => m.role?.id === 'button')).toBe(true);
    expect(result.query).toBeUndefined();
    expect(result.interpreted).toEqual([]);
  });

  it('the filters narrow a query', async () => {
    const result = await search({
      path: 'specializations/ui',
      query: 'the main action of the screen',
      layer: 'controls',
      emphasis: 'high',
      limit: 20,
    });
    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.matches.every((m) => m.layer === 'controls')).toBe(true);
    expect(typesOf(result)).toContain('ui/button');
  });

  it('limit and more: the matches left out are counted', async () => {
    const all = await search({
      path: 'specializations/ui',
      query: 'the main action of the screen',
      limit: 20,
    });
    const one = await search({
      path: 'specializations/ui',
      query: 'the main action of the screen',
      limit: 1,
    });
    expect(one.matches).toHaveLength(1);
    expect(one.more).toBe(all.matches.length - 1);
    expect(typesOf(one)).toEqual(typesOf(all).slice(0, 1));
  });

  it('a type with slots says them', async () => {
    const result = await search({ path: 'specializations/ui', kind: 'card', limit: 20 });
    const card = result.matches.find((m) => m.type === 'ui/card');
    expect(card).toBeDefined();
    expect(card?.slots).toEqual(['content']);
  });

  it('nothing that matches is not an error: no matches, the words nothing matched and a hint', async () => {
    const result = await search({
      path: 'specializations/ui',
      query: 'zzzqqq',
    });
    expect(result.matches).toEqual([]);
    expect(result.more).toBe(0);
    expect(result.unmatched).toEqual(['zzzqqq']);
    expect(result.hint).toBe(NO_MATCH_HINT);
    expect(result.libraries).toHaveLength(1);
  });
});

describe('the libraries of a project (decision 14)', () => {
  /** On a tie of score and matched units the library applied first comes first. */
  function expectTieOrder(result: Search) {
    const applied = result.libraries.map((l) => l.spec);
    const rank = (m: Match) => applied.indexOf(m.type.split('/')[0] as string);
    for (let i = 1; i < result.matches.length; i++) {
      const [prev, next] = [result.matches[i - 1], result.matches[i]] as [Match, Match];
      if (prev.score === next.score && prev.why.length === next.why.length)
        expect(rank(prev)).toBeLessThanOrEqual(rank(next));
    }
  }

  it('searches every applied specialization in the applied order', async () => {
    const project = await projectWith('ui', 'blocks');
    const question = 'the main action of the screen';
    const result = await search({ project, query: question, limit: 20 });
    expect(libraryIds(result)).toEqual(['ui', 'blocks']);
    const libs = new Set(typesOf(result).map((t) => t.split('/')[0]));
    expect(libs.has('ui') && libs.has('blocks')).toBe(true);
    const scores = result.matches.map((m) => m.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expectTieOrder(result);
  });

  it('applied in the other order, the other library comes first on a tie', async () => {
    const project = await projectWith('blocks', 'ui');
    const result = await search({
      project,
      query: 'the main action of the screen',
      limit: 20,
    });
    expect(libraryIds(result)).toEqual(['blocks', 'ui']);
    expectTieOrder(result);
  });

  it('specId narrows the search to one library', async () => {
    const project = await projectWith('ui', 'blocks');
    const result = await search({ project, specId: 'blocks', query: 'tag' });
    expect(result.libraries.map((l) => l.spec)).toEqual(['blocks']);
    expect(result.matches.every((m) => m.type.startsWith('blocks/'))).toBe(true);
  });
});

describe('what a library lacks is never an error', () => {
  it('a library that is a single file has no package: the types still answer', async () => {
    const dir = join(root, 'specializations', 'single');
    mkdirSync(dir, { recursive: true });
    const spec = JSON.parse(
      readFileSync(join(root, 'specializations', 'ui', 'ui.spec.json'), 'utf8'),
    ) as {
      layers: { annotationTypes: Json[] }[];
    };
    for (const layer of spec.layers)
      for (const type of layer.annotationTypes) {
        delete type.component;
        delete type.doc;
      }
    writeFileSync(join(dir, 'ui.spec.json'), JSON.stringify(spec));
    const result = await search({
      path: 'specializations/single/ui.spec.json',
      query: 'tag',
    });
    expect(result.matches).toEqual([]);
    expect(result.hint).toBe(NO_MATCH_HINT);
    const [library] = result.libraries as [Library];
    expect(library.components).toBe(0);
  });

  it('a component file that does not load leaves the type with its other texts', async () => {
    const folder = copyLibrary(UI, 'ui-broken-component');
    writeFileSync(join(root, folder, 'components', 'ui-button.json'), '{ not json');
    const result = await search({ path: folder, query: 'the main action of the screen' });
    expect(typesOf(result)).not.toContain('ui-broken-component/button');
    expect(result.matches.length).toBeGreaterThan(0);
  });

  it('a missing package document leaves hasDoc as the type declares it', async () => {
    const folder = copyLibrary(UI, 'ui-no-doc');
    rmSync(join(root, folder, 'docs', 'ui-button.md'));
    const result = await search({ path: folder, query: 'the main action of the screen' });
    const button = result.matches.find((m) => m.type.endsWith('/button'));
    expect(button).toBeDefined();
    expect(button?.hasDoc).toBe(true);
  });

  it('a document in an external repository is not read: hasDoc is true', async () => {
    const folder = copyLibrary(UI, 'ui-external-doc', (spec) => {
      spec.docRepos = [{ id: 'docs-repo', url: 'https://example.com/docs' }];
      const layers = spec.layers as { annotationTypes: Json[] }[];
      for (const layer of layers)
        for (const type of layer.annotationTypes)
          if (type.id === 'button') type.doc = { repo: 'docs-repo', path: 'button.md' };
    });
    const result = await search({ path: folder, query: 'the main action of the screen' });
    const button = result.matches.find((m) => m.type.endsWith('/button'));
    expect(button?.hasDoc).toBe(true);
  });

  it('a library with no usage, description, document or accessibility still answers by name', async () => {
    const folder = copyLibrary(UI, 'ui-stripped', (spec) => {
      const layers = spec.layers as { annotationTypes: Json[] }[];
      for (const layer of layers)
        for (const type of layer.annotationTypes)
          for (const key of ['usage', 'description', 'doc', 'accessibility', 'examples'])
            delete type[key];
    });
    const result = await search({ path: folder, query: 'tag' });
    expect(typesOf(result)).toEqual(['ui/chip']);
    const [library] = result.libraries as [Library];
    expect(library.usage.declared).toBe(0);
    expect(library.usage.of).toBe(27);
    expect(library.hint).toBe(NO_USAGE_HINT);
    const [chip] = result.matches as [Match];
    expect(chip.hasDoc).toBe(false);
    expect(chip.examples).toBe(0);
  });
});

describe('the tool is read-only', () => {
  it('does not change the project or the library', async () => {
    const project = await projectWith('ui');
    const file = join(root, 'projetos', project, 'mapping.json');
    const before = readFileSync(file, 'utf8');
    await search({ project, query: 'tag' });
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('uses the second library file of the blocks fixture without writing', async () => {
    const before = readFileSync(
      join(root, 'specializations', 'blocks', BLOCKS.specFile),
      'utf8',
    );
    await search({ path: 'specializations/blocks', query: 'tag' });
    expect(
      readFileSync(join(root, 'specializations', 'blocks', BLOCKS.specFile), 'utf8'),
    ).toBe(before);
  });
});

// FC4 (decision 20): each library entry with matches carries the ready arguments of the `render_catalog` call that
// draws its matches in rank order.
describe('the sheet block (decision 20)', () => {
  /** The cells of the sheet a search hands over, by calling `render_catalog` with the block unchanged. */
  async function drawn(sheet: Sheet) {
    const call = await mcp.call<{ cells: { n: number; type: string; values?: Json }[] }>(
      'render_catalog',
      sheet as unknown as Json,
    );
    return ok(call);
  }

  it('by path: `{ path }` and the matches in rank order, each with its values', async () => {
    const result = await search({
      path: 'specializations/ui',
      query: 'the main action of the screen',
    });
    const [library] = result.libraries as [Library];
    expect(library.sheet).toBeDefined();
    expect(library.sheet).toMatchObject({ path: 'specializations/ui' });
    expect(library.sheet!.specId).toBeUndefined();
    expect(library.sheet!.types.map((t) => `ui/${t.type}`)).toEqual(typesOf(result));
    const button = library.sheet!.types.find((t) => t.type === 'button')!;
    expect(button.values).toEqual({ variant: 'primary' });
    // A match with no values gives a bare type.
    for (const [i, entry] of library.sheet!.types.entries()) {
      const match = result.matches[i] as Match;
      if (match.values === undefined) expect(entry.values).toBeUndefined();
    }
  });

  it('passes unchanged to render_catalog and gives one cell per match, in order', async () => {
    const result = await search({
      path: 'specializations/ui',
      query: 'the main action of the screen',
    });
    const [library] = result.libraries as [Library];
    const sheet = await drawn(library.sheet!);
    expect(sheet.cells.map((c) => `ui/${c.type}`)).toEqual(typesOf(result));
    expect(sheet.cells.map((c) => c.n)).toEqual([1, 2, 3, 4, 5]);
  });

  it('by project: `{ project, specId }`, one block per library that has matches', async () => {
    const project = await projectWith('ui', 'blocks');
    const result = await search({
      project,
      query: 'the main action of the screen',
      limit: 20,
    });
    const withSheet = result.libraries.filter((l) => l.sheet !== undefined);
    expect(withSheet.length).toBeGreaterThan(0);
    for (const library of withSheet) {
      expect(library.sheet).toMatchObject({ project, specId: library.spec });
      expect(library.sheet!.path).toBeUndefined();
      const ids = typesOf(result)
        .filter((t) => t.startsWith(`${library.spec}/`))
        .map((t) => t.split('/')[1]);
      expect(library.sheet!.types.map((t) => t.type)).toEqual(ids);
      const sheet = await drawn(library.sheet!);
      expect(sheet.cells.map((c) => c.type)).toEqual(ids);
    }
  });

  it('an applied copy that is a single file with no package folder has no sheet (render_catalog would refuse it)', async () => {
    const project = await projectWith('ui');
    const dir = join(root, 'projetos', project);
    const file = join(dir, 'mapping.json');
    const data = JSON.parse(readFileSync(file, 'utf8')) as {
      specializations: { id: string; file: string }[];
    };
    const ui = data.specializations.find((s) => s.id === 'ui')!;
    cpSync(join(dir, ui.file), join(dir, 'specs', 'ui.spec.json'));
    ui.file = 'specs/ui.spec.json';
    rmSync(join(dir, 'specs', 'ui'), { recursive: true });
    writeFileSync(file, JSON.stringify(data, null, 2));
    const result = await search({ project, query: 'the main action of the screen' });
    expect(result.matches.length).toBeGreaterThan(0);
    const library = result.libraries.find((l) => l.spec === 'ui')!;
    expect(library.sheet).toBeUndefined();
  });

  it('a library without matches has no sheet', async () => {
    const result = await search({ path: 'specializations/ui', query: 'xyzzy plugh' });
    expect(result.matches).toEqual([]);
    for (const library of result.libraries) expect(library.sheet).toBeUndefined();
  });
});

describe('the reads of a library (D5)', () => {
  it('reads each component file and each document once per call, even when types share them', async () => {
    const reads: string[] = [];
    const source: PackageSource = {
      spec: makeSpec([
        { id: 'one', name: 'One', doc: 'docs/shared.md' },
        { id: 'two', name: 'Two', doc: 'docs/shared.md' },
        { id: 'three', name: 'Three', component: 'other.json', doc: 'docs/three.md' },
      ]),
      dir: '/package',
      specPath: 'spec.json',
      read: async (path) => {
        reads.push(path);
        return path.endsWith('.md') ? '# Heading\n\nA paragraph.' : null;
      },
      resolve: (ref) => ref,
    };
    const library = await libraryOf(source);
    expect([...reads].sort()).toEqual([
      'c.json',
      'docs/shared.md',
      'docs/three.md',
      'other.json',
    ]);
    expect([...(library.documents ?? new Map()).keys()].sort()).toEqual([
      'one',
      'three',
      'two',
    ]);
  });
});

describe('a query of stop words only (D4, decision 14)', () => {
  it('is not an argument error: no match and the hint', async () => {
    const result = await search({ path: 'specializations/ui', query: 'the of how is' });
    expect(result.matches).toEqual([]);
    expect(result.interpreted).toEqual([]);
    expect(result.unmatched).toEqual([]);
    expect(result.hint).toBe(NO_MATCH_HINT);
  });
});

describe('the inferred emphasis (decision 29 of #5128)', () => {
  it('a header with an enum of icon names and no usage returns no emphasis', async () => {
    const source: PackageSource = {
      spec: makeSpec([
        {
          id: 'header',
          name: 'Header',
          fields: [
            {
              key: 'icon',
              label: 'Icon',
              type: 'enum',
              options: ['chart-bar-filled', 'high-heels', 'link', 'home', 'settings'],
              default: 'link',
            },
          ],
        },
      ]),
      dir: '/package',
      specPath: 'spec.json',
      read: async () => null,
      resolve: (ref) => ref,
    };
    const library = await libraryOf(source);
    const result = searchComponents([library], { query: 'header' });
    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.matches[0]?.emphasis).toBeUndefined();
  });
});
