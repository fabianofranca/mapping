import {
  cpSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NO_PATTERNS_HINT, NO_PATTERN_MATCH_HINT } from '../../src/model';
import type { IntentNode } from '../../src/model/intentTree';
import {
  SCREEN_LIBRARIES,
  readOperations,
  readSpecJson,
  type ScreenLibrary,
} from '../support/screenLibraries';
import { PROJECT, applyBatch, libraryWorkspace, type Served } from './createTreeSupport';
import { errorOf, ok } from './proposalSupport';

// `list_patterns` and `get_pattern` (stage #3591, SP3, decisions 16 to 19), through the MCP as an agent uses
// them: the libraries in scope, the entries, the ranking, the project's screens, the answers of both tools and
// their errors. The ranking itself is pinned in `tests/model/patternSearch.test.ts`.

type Json = Record<string, unknown>;

interface Entry {
  id: string;
  name: string;
  description?: string;
  when?: string;
  whenNot?: string;
  aliases?: string[];
  appliesIn?: Record<string, string[]>;
  root?: string;
  nodes?: number;
  states?: string[];
  error?: string;
  hasDoc: boolean;
  score?: number;
  why?: { words: string; in: string; weight: number }[];
}

interface Screen {
  ref: string;
  name: string;
  page: { id: string; name: string } | null;
  width: number;
  height: number;
  effectiveClasses: Record<string, string>;
  trees: number;
  nodes: number;
  roots: string[];
  variants?: string[];
  score?: number;
  why?: { words: string; in: string; weight: number }[];
}

interface Listing {
  query?: string;
  interpreted?: { words: string }[];
  unmatched?: string[];
  patterns: Entry[];
  screens?: Screen[];
  more: { patterns: number; screens: number };
  libraries: { spec: string; name: string; patterns: number; hint?: string }[];
  hint?: string;
}

interface Pattern extends Omit<Entry, 'states'> {
  file: string;
  doc?: string;
  tree: IntentNode;
  states: { id: string; name?: string; tree: IntentNode; nodes: number }[];
}

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;
const BLOCKS = SCREEN_LIBRARIES.find((l) => l.id === 'blocks') as ScreenLibrary;

let ws: Served;
let bareRoot: string;

const list = async (args: Json): Promise<Listing> =>
  ok(await ws.mcp.call<Listing>('list_patterns', args));
const listFailure = async (args: Json) =>
  errorOf(await ws.mcp.call('list_patterns', args));
const get = async (args: Json): Promise<Pattern> =>
  ok(await ws.mcp.call<Pattern>('get_pattern', args));
const getFailure = async (args: Json) => errorOf(await ws.mcp.call('get_pattern', args));

const ids = (listing: Listing) => listing.patterns.map((p) => p.id);

/** A copy of `ui` under the roots with its spec edited in memory. */
function copyUi(folder: string, edit: (spec: Json) => void): string {
  const dir = join(bareRoot, folder);
  cpSync(resolve(UI.dir), dir, { recursive: true });
  const file = join(dir, UI.specFile);
  const spec = JSON.parse(readFileSync(file, 'utf8')) as Json;
  edit(spec);
  writeFileSync(file, JSON.stringify(spec, null, 2));
  return `extra/${folder}`;
}

beforeAll(async () => {
  ws = await libraryWorkspace([UI, BLOCKS]);
  bareRoot = join(ws.base, 'root', 'extra');
  mkdirSync(bareRoot, { recursive: true });
  // The Team screen of the fixture: four containers, three of them variants of the first.
  await applyBatch(ws, readOperations(UI.screens.team));
}, 60_000);

afterAll(async () => {
  await ws?.close();
});

describe('the arguments (decision 16)', () => {
  it.each<[string, Json, string]>([
    [
      'path with project',
      { path: 'screens/specs/ui', project: PROJECT },
      '`path` cannot go with `project` or `specId`',
    ],
    [
      'path with specId',
      { path: 'screens/specs/ui', specId: 'ui' },
      '`path` cannot go with `project` or `specId`',
    ],
    ['specId without project', { specId: 'ui' }, '`specId` needs `project`'],
    [
      'neither project nor path',
      { query: 'team' },
      'give `project` (every applied specialization, or one with `specId`) or `path`',
    ],
    [
      'a blank query',
      { path: 'screens/specs/ui', query: '  ' },
      '`query` is 1 to 200 characters',
    ],
    [
      'a query of 201 characters',
      { path: 'screens/specs/ui', query: 'a'.repeat(201) },
      '`query` is 1 to 200 characters',
    ],
    [
      'limit 0',
      { path: 'screens/specs/ui', limit: 0 },
      '`limit` is a whole number from 1 to 50',
    ],
    [
      'limit 51',
      { path: 'screens/specs/ui', limit: 51 },
      '`limit` is a whole number from 1 to 50',
    ],
  ])('%s is invalid-arguments', async (_name, args, message) => {
    const error = await listFailure(args);
    expect(error.code).toBe('invalid-arguments');
    expect(error.message).toBe(message);
  });

  it('a specId that is not applied is not-found, listing the applied ones', async () => {
    const error = await listFailure({ project: PROJECT, specId: 'nobody' });
    expect(error.code).toBe('not-found');
    expect(error.message).toBe('specialization not applied: nobody');
    expect(error.applied as string[]).toEqual(['ui', 'blocks']);
  });
});

describe('a library by path (decisions 14 and 16)', () => {
  it('ui lists its two patterns with every key of the entry', async () => {
    const result = await list({ path: 'screens/specs/ui' });
    expect(ids(result)).toEqual(['ui/team-list', 'ui/team-list-wide']);
    expect(result.patterns[0]).toEqual({
      id: 'ui/team-list',
      name: 'Team list',
      description: 'A searchable list of people with one main action.',
      when: 'A screen that lists the members of a team, finds one by name and invites another.',
      whenNot: 'A list without search or without a main action.',
      aliases: ['members', 'people list'],
      appliesIn: { window: ['compact', 'medium'] },
      root: 'ui/screen',
      nodes: expect.any(Number),
      states: ['empty', 'loading', 'error'],
      hasDoc: true,
    });
    expect(result.patterns[0]!.nodes).toBeGreaterThan(10);
    expect(result.patterns[1]).toMatchObject({
      id: 'ui/team-list-wide',
      root: 'ui/screen',
      states: [],
      hasDoc: false,
    });
    expect(result.patterns[1]!.aliases).toBeUndefined();
    expect(result.libraries).toEqual([
      { spec: 'ui', name: expect.any(String), patterns: 2 },
    ]);
    expect(result.more).toEqual({ patterns: 0, screens: 0 });
    expect(result).not.toHaveProperty('screens');
    expect(result).not.toHaveProperty('hint');
    expect(result.patterns.every((p) => p.score === undefined)).toBe(true);
  });

  it('a library without patterns answers with no error, no warning and the hint on its entry', async () => {
    const result = await list({ path: 'screens/specs/blocks' });
    expect(result.patterns).toEqual([]);
    expect(result.libraries).toEqual([
      { spec: 'blocks', name: expect.any(String), patterns: 0, hint: NO_PATTERNS_HINT },
    ]);
    expect(result).not.toHaveProperty('hint');
    expect(result).not.toHaveProperty('warnings');
    expect(result).not.toHaveProperty('screens');
    expect(NO_PATTERNS_HINT).toBe('this library declares no screen pattern');
  });

  it('a pattern whose file does not load keeps its entry, with `error` in place of the three keys', async () => {
    const path = copyUi('broken', (spec) => {
      const patterns = spec.patterns as { file: string }[];
      patterns[1]!.file = 'patterns/missing.json';
    });
    writeFileSync(join(bareRoot, 'broken', 'patterns', 'ui-team-list.json'), '{ nope');
    const result = await list({ path });
    expect(ids(result)).toEqual(['ui/team-list', 'ui/team-list-wide']);
    for (const entry of result.patterns) {
      expect(Object.keys(entry)).toContain('error');
      expect(entry).not.toHaveProperty('root');
      expect(entry).not.toHaveProperty('nodes');
      expect(entry).not.toHaveProperty('states');
    }
    expect(result.patterns[0]!.error).toMatch(/JSON/i);
    expect(result.patterns[1]!.error).toContain('patterns/missing.json');
    expect(result.libraries[0]!.patterns).toBe(2);
  });
});

describe('the libraries of a project and its screens (decisions 16 and 18)', () => {
  it('lists the applied libraries in the applied order, with their number of patterns', async () => {
    const result = await list({ project: PROJECT });
    expect(result.libraries.map((l) => [l.spec, l.patterns, l.hint])).toEqual([
      ['ui', 2, undefined],
      ['blocks', 0, NO_PATTERNS_HINT],
    ]);
    expect(ids(result)).toEqual(['ui/team-list', 'ui/team-list-wide']);
  });

  it('one library with `specId`', async () => {
    const result = await list({ project: PROJECT, specId: 'ui' });
    expect(result.libraries.map((l) => l.spec)).toEqual(['ui']);
  });

  it('lists the four containers of the Team screen with every key and their variants', async () => {
    const result = await list({ project: PROJECT });
    const screens = result.screens!;
    expect(screens.map((s) => s.name)).toEqual([
      'Team',
      'Team — empty',
      'Team — loading',
      'Team — error',
    ]);
    const [team, ...states] = screens;
    expect(team).toMatchObject({
      name: 'Team',
      width: 360,
      height: 800,
      effectiveClasses: { window: 'compact' },
      trees: 1,
      roots: ['ui/screen'],
    });
    expect(team!.ref).toMatch(/^mapping:\/\/screens\/i\//);
    expect(team!.page).toEqual({ id: expect.any(String), name: expect.any(String) });
    expect(team!.nodes).toBeGreaterThan(10);
    expect(team!.variants).toEqual(states.map((s) => s.ref));
    for (const state of states) expect(state.variants).toContain(team!.ref);
    expect(screens.every((s) => s.score === undefined)).toBe(true);
  });

  it('with `specId`, only the screens with an instance of that library', async () => {
    expect((await list({ project: PROJECT, specId: 'ui' })).screens).toHaveLength(4);
    expect((await list({ project: PROJECT, specId: 'blocks' })).screens).toEqual([]);
  });

  it('a screen read back: get_tree with its ref returns the tree get_pattern gives for ui/team-list', async () => {
    const { screens } = await list({ project: PROJECT });
    const read = ok(
      await ws.mcp.call<{ trees: { tree: IntentNode; omitted: unknown[] }[] }>(
        'get_tree',
        {
          project: PROJECT,
          ref: screens![0]!.ref,
        },
      ),
    );
    expect(read.trees).toHaveLength(1);
    expect(read.trees[0]!.omitted).toEqual([]);
    const pattern = await get({ path: 'screens/specs/ui', id: 'ui/team-list' });
    expect(read.trees[0]!.tree).toEqual(pattern.tree);
  });
});

describe('the question (decision 17)', () => {
  it('ranks the patterns and the screens of the project, each with why', async () => {
    const result = await list({ project: PROJECT, query: 'team' });
    expect(result.query).toBe('team');
    expect(result.interpreted).toEqual([{ words: 'team' }]);
    expect(result.unmatched).toEqual([]);
    expect(ids(result)).toEqual(['ui/team-list', 'ui/team-list-wide']);
    expect(result.patterns[0]).toMatchObject({
      score: 6,
      why: [{ words: 'team', in: 'name', weight: 6 }],
    });
    expect(result.screens!.map((s) => [s.name, s.score])).toEqual([
      ['Team', 6],
      ['Team — empty', 6],
      ['Team — loading', 6],
      ['Team — error', 6],
    ]);
    expect(result.screens![0]!.why).toEqual([{ words: 'team', in: 'name', weight: 6 }]);
  });

  it('an alias and the document are read; `whenNot` is not', async () => {
    const byAlias = await list({ path: 'screens/specs/ui', query: 'members' });
    expect(byAlias.patterns[0]!.why).toEqual([
      { words: 'member', in: 'alias', weight: 5 },
    ]);
    // The words of `whenNot` of team-list ("A list without search or without a main action.").
    const byWhenNot = await list({ path: 'screens/specs/ui', query: 'without' });
    expect(byWhenNot.patterns).toEqual([]);
  });

  it('nothing matched gives the empty lists, `unmatched` and the hint', async () => {
    const result = await list({ project: PROJECT, query: 'zebra' });
    expect(result.patterns).toEqual([]);
    expect(result.screens).toEqual([]);
    expect(result.unmatched).toEqual(['zebra']);
    expect(result.hint).toBe(NO_PATTERN_MATCH_HINT);
    expect(result.libraries).toHaveLength(2);
  });
});

describe('`containerClasses` and `limit` (decision 16)', () => {
  it('on ui, expanded gives only team-list-wide and compact only team-list', async () => {
    const expanded = await list({
      path: 'screens/specs/ui',
      containerClasses: { window: 'expanded' },
    });
    expect(ids(expanded)).toEqual(['ui/team-list-wide']);
    const compact = await list({
      path: 'screens/specs/ui',
      containerClasses: { window: 'compact' },
    });
    expect(ids(compact)).toEqual(['ui/team-list']);
  });

  it('leaves out the screens whose effective classes have the set with another class', async () => {
    const expanded = await list({
      project: PROJECT,
      containerClasses: { window: 'expanded' },
    });
    expect(expanded.screens).toEqual([]);
    const compact = await list({
      project: PROJECT,
      containerClasses: { window: 'compact' },
    });
    expect(compact.screens).toHaveLength(4);
    const unknown = await list({
      project: PROJECT,
      containerClasses: { shape: 'round' },
    });
    expect(unknown.screens).toHaveLength(4);
    expect(ids(unknown)).toHaveLength(2);
  });

  it('`limit` cuts each list and `more` counts what it left out', async () => {
    const result = await list({ project: PROJECT, limit: 1 });
    expect(result.patterns).toHaveLength(1);
    expect(result.screens).toHaveLength(1);
    expect(result.more).toEqual({ patterns: 1, screens: 3 });
  });
});

describe('get_pattern (decision 19)', () => {
  it('reads by <specId>/<patternId> and by the bare id; the answer carries the entry as written, the document, the tree and the states', async () => {
    const full = await get({ path: 'screens/specs/ui', id: 'ui/team-list' });
    const bare = await get({ path: 'screens/specs/ui', id: 'team-list' });
    expect(bare).toEqual(full);
    expect(full).toMatchObject({
      id: 'ui/team-list',
      name: 'Team list',
      description: 'A searchable list of people with one main action.',
      aliases: ['members', 'people list'],
      appliesIn: { window: ['compact', 'medium'] },
      file: 'patterns/ui-team-list.json',
      root: 'ui/screen',
    });
    expect(full.doc).toBe(
      readFileSync(join(UI.dir, 'patterns', 'ui-team-list.md'), 'utf8'),
    );
    expect(full.tree.type).toBe('ui/screen');
    expect(full.states.map((s) => [s.id, s.name])).toEqual([
      ['empty', 'Empty'],
      ['loading', 'Loading'],
      ['error', 'Error'],
    ]);
    for (const state of full.states) {
      expect(state.nodes).toBeGreaterThan(0);
      expect(state.tree.type).toBe('ui/screen');
    }
    const listed = await list({ path: 'screens/specs/ui' });
    expect(full.nodes).toBe(listed.patterns[0]!.nodes);
  });

  it('works from a project, where the library is applied', async () => {
    const found = await get({ project: PROJECT, id: 'ui/team-list-wide' });
    expect(found.id).toBe('ui/team-list-wide');
    expect(found).not.toHaveProperty('doc');
    expect(found.states).toEqual([]);
  });

  it('writes every node type as <specId>/<typeId>, also when the file wrote it bare', async () => {
    const path = copyUi('bare', () => undefined);
    const file = join(bareRoot, 'bare', 'patterns', 'ui-team-list-wide.json');
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll('"ui/', '"'));
    const found = await get({ path, id: 'team-list-wide' });
    const types = (node: IntentNode): string[] => [
      node.type,
      ...(node.children ?? []).flatMap(types),
    ];
    expect(types(found.tree).every((t) => t.startsWith('ui/'))).toBe(true);
    expect(found.tree.type).toBe('ui/screen');
    // The same file read from the other copy gives the same tree.
    const original = await get({ path: 'screens/specs/ui', id: 'team-list-wide' });
    expect(found.tree).toEqual(original.tree);
  });

  it('an unknown id is not-found with the ids that exist', async () => {
    const error = await getFailure({ path: 'screens/specs/ui', id: 'ui/nope' });
    expect(error.code).toBe('not-found');
    expect(error.available).toEqual(['ui/team-list', 'ui/team-list-wide']);
    const bare = await getFailure({ project: PROJECT, id: 'nope' });
    expect(bare.code).toBe('not-found');
    expect(bare.available).toEqual(['ui/team-list', 'ui/team-list-wide']);
    const library = await getFailure({ project: PROJECT, id: 'blocks/team-list' });
    expect(library.code).toBe('not-found');
  });

  it('the same bare id in two libraries in scope is invalid-arguments with the matches', async () => {
    const twin = await libraryWorkspace([UI, twinOfUi()]);
    try {
      const error = errorOf(
        await twin.mcp.call('get_pattern', { project: PROJECT, id: 'team-list' }),
      );
      expect(error.code).toBe('invalid-arguments');
      expect(error.matches).toEqual(['ui/team-list', 'ui-twin/team-list']);
    } finally {
      await twin.close();
    }
  });

  it('a pattern file with an error is invalid-library with the issues', async () => {
    const path = copyUi('invalid', () => undefined);
    const file = join(bareRoot, 'invalid', 'patterns', 'ui-team-list-wide.json');
    const json = JSON.parse(readFileSync(file, 'utf8')) as {
      tree: { children: IntentNode[] };
    };
    // A type the library does not have, in the first child.
    json.tree.children[0] = { type: 'ui/not-a-type' };
    writeFileSync(file, JSON.stringify(json));
    const error = await getFailure({ path, id: 'team-list-wide' });
    expect(error.code).toBe('invalid-library');
    const issues = error.errors as { file: string; path: string; message: string }[];
    expect(issues[0]).toMatchObject({
      file: 'patterns/ui-team-list-wide.json',
      path: 'tree.children[0].type',
    });
    writeFileSync(file, '{ not json');
    const broken = await getFailure({ path, id: 'team-list-wide' });
    expect(broken.code).toBe('invalid-library');
  });
});

describe('nothing is written, and the descriptions', () => {
  function snapshot(dir: string, into = new Map<string, string>()): Map<string, string> {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) snapshot(full, into);
      else into.set(full, readFileSync(full).toString('base64'));
    }
    return into;
  }

  it('both tools leave the project folder and the package folders as they were', async () => {
    const before = snapshot(join(ws.base, 'root'));
    await list({ project: PROJECT, query: 'team' });
    await list({ path: 'screens/specs/ui' });
    await get({ project: PROJECT, id: 'ui/team-list' });
    await get({ path: 'screens/specs/ui', id: 'team-list-wide' });
    expect(snapshot(join(ws.base, 'root'))).toEqual(before);
  });

  it('each description says what the tool reads, returns and does not do, with no order or preference', async () => {
    const { tools } = await ws.mcp.client.listTools();
    const description = (name: string) =>
      tools.find((t) => t.name === name)?.description ?? '';
    const listText = description('list_patterns');
    const getText = description('get_pattern');
    expect(listText).toContain('get_tree');
    expect(listText).toMatch(/example of a screen, not a rule/);
    expect(listText).toMatch(/Read-only/);
    expect(getText).toMatch(/Read-only/);
    expect(getText).toContain('create_tree');
    for (const text of [listText, getText]) {
      expect(text).not.toMatch(/\b(always|first|prefer|better|best|before)\b/i);
    }
  });
});

/** A copy of `ui` under another id, so two libraries in scope have a pattern with the same bare id. */
function twinOfUi(): ScreenLibrary {
  const dir = join(bareRoot, 'twin');
  cpSync(resolve(UI.dir), dir, { recursive: true });
  const spec = readSpecJson(UI) as Json;
  writeFileSync(
    join(dir, UI.specFile),
    JSON.stringify({ ...spec, id: 'ui-twin', name: 'Twin' }),
  );
  return { ...UI, id: 'ui-twin', dir };
}
