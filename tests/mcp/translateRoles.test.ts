import { createHash } from 'node:crypto';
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
import { translateRoles, type RoleNode, type SearchLibrary } from '../../src/model';
import {
  DEEP,
  TEAM_BY_ROLES,
  TEAM_WITH_SUBSTITUTES,
  withGivenType,
} from '../support/roleTreeSamples';
import {
  SCREEN_LIBRARIES,
  loadScreenLibrary,
  type ScreenLibrary,
} from '../support/screenLibraries';
import {
  ADD_CONTAINER,
  PROJECT,
  libraryWorkspace,
  plan,
  rawCall,
  tree_,
  type Served,
} from './createTreeSupport';
import { errorOf, ok } from './proposalSupport';

// `translate_roles` (stage #3591, SP5, decisions 23 to 25), through the MCP as an agent uses it: the arguments,
// the answer, the shape mistakes, what a library lacks (never an error), the trees ready for `create_tree` and
// the proof that nothing is written. The translation itself is pinned in `tests/model/roleTree/`.

type Json = Record<string, unknown>;

interface Answer extends Json {
  trees: { tree: Json; nodes: number; from: string }[];
  mapped: Json[];
  unmapped: { node: string; reason: string }[];
  types: Json[];
  counts: Json;
  libraries: { spec: string; name: string }[];
  hint?: string;
}

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;
const BLOCKS = SCREEN_LIBRARIES.find((l) => l.id === 'blocks') as ScreenLibrary;

let ws: Served;
let bareRoot: string;

const translate = async (args: Json): Promise<Answer> =>
  ok(await ws.mcp.call<Answer>('translate_roles', args));
const failure = async (args: Json) => errorOf(await ws.mcp.call('translate_roles', args));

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

/** Every file under a folder with a hash of its content: what "nothing is written" compares. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (folder: string): void => {
    for (const name of readdirSync(folder).sort()) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) walk(path);
      else
        out[path.slice(dir.length)] = createHash('sha1')
          .update(readFileSync(path))
          .digest('hex');
    }
  };
  walk(dir);
  return out;
}

function searchLibrary(lib: ScreenLibrary): SearchLibrary {
  const loaded = loadScreenLibrary(lib);
  return { spec: loaded.spec, components: loaded.catalog.get(lib.id)!.byType };
}

const SAMPLES = (lib: ScreenLibrary): Record<string, RoleNode> => ({
  'team by roles': TEAM_BY_ROLES,
  'team with substitutes': TEAM_WITH_SUBSTITUTES,
  deep: DEEP,
  'with a given type': withGivenType(lib.id === 'ui' ? 'ui/list-item' : 'blocks/entry'),
});

const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

beforeAll(async () => {
  ws = await libraryWorkspace([UI, BLOCKS], {
    scratchFiles: {
      'team.json': JSON.stringify(TEAM_BY_ROLES),
      'broken.json': JSON.stringify({ kind: 'screen', role: 'nope', extra: 1 }),
      'not-json.json': '{ this is not json',
    },
    files: { 'team-roles.json': JSON.stringify(TEAM_BY_ROLES) },
  });
  bareRoot = join(ws.base, 'root', 'extra');
  mkdirSync(bareRoot, { recursive: true });
}, 60_000);

afterAll(async () => {
  await ws?.close();
});

describe('the arguments (decision 23)', () => {
  it.each<[string, Json, string]>([
    [
      'path with project',
      { path: 'screens/specs/ui', project: PROJECT, tree: TEAM_BY_ROLES },
      '`path` cannot go with `project` or `specId`',
    ],
    [
      'path with specId',
      { path: 'screens/specs/ui', specId: 'ui', tree: TEAM_BY_ROLES },
      '`path` cannot go with `project` or `specId`',
    ],
    [
      'specId without project',
      { specId: 'ui', tree: TEAM_BY_ROLES },
      '`specId` needs `project`',
    ],
    [
      'neither project nor path',
      { tree: TEAM_BY_ROLES },
      'give `project` (every applied specialization, or one with `specId`) or `path`',
    ],
  ])('%s is invalid-arguments, like list_patterns', async (_name, args, message) => {
    const error = await failure(args);
    expect(error.code).toBe('invalid-arguments');
    expect(error.message).toBe(message);
    const listed = errorOf(
      await ws.mcp.call('list_patterns', {
        ...args,
        tree: undefined,
      }),
    );
    expect(listed.message).toBe(message);
  });

  it('a specId that is not applied is not-found, listing the applied ones', async () => {
    const error = await failure({
      project: PROJECT,
      specId: 'nobody',
      tree: TEAM_BY_ROLES,
    });
    expect(error.code).toBe('not-found');
    expect(error.message).toBe('specialization not applied: nobody');
    expect(error.applied as string[]).toEqual(['ui', 'blocks']);
  });

  it.each<[string, Json]>([
    ['neither tree nor file', {}],
    ['both tree and file', { tree: TEAM_BY_ROLES, file: 'team.json' }],
  ])('%s is invalid-arguments', async (_name, extra) => {
    const error = await failure({ path: 'screens/specs/ui', ...extra });
    expect(error.code).toBe('invalid-arguments');
    expect(error.message).toBe(
      'provide `tree` (the inline tree) or `file` (a .json inside the roots), one of the two',
    );
  });

  it('containerClasses is { set: class }', async () => {
    const refused = await rawCall(ws.mcp, 'translate_roles', {
      path: 'screens/specs/ui',
      tree: TEAM_BY_ROLES,
      containerClasses: { window: 3 },
    });
    expect(refused.isError).toBe(true);
    const accepted = await translate({
      path: 'screens/specs/ui',
      tree: TEAM_BY_ROLES,
      containerClasses: { window: 'compact' },
    });
    expect(accepted.trees).toHaveLength(1);
  });
});

describe('the answer (decision 23)', () => {
  it('is the model answer plus the libraries in scope, with no hint when everything has a type', async () => {
    const answer = await translate({ path: 'screens/specs/ui', tree: TEAM_BY_ROLES });
    expect(answer.libraries).toEqual([{ spec: 'ui', name: expect.any(String) }]);
    expect(answer.unmapped).toEqual([]);
    expect(answer).not.toHaveProperty('hint');
    expect(Object.keys(answer).sort()).toEqual(
      ['counts', 'libraries', 'mapped', 'types', 'trees', 'unmapped'].sort(),
    );
  });

  it('gives a hint when a node had no type, with the count', async () => {
    const answer = await translate({ path: 'screens/specs/blocks', tree: TEAM_BY_ROLES });
    expect(answer.unmapped.length).toBeGreaterThan(0);
    expect(answer.hint).toBe(
      `${answer.unmapped.length} node(s) had no type: see "unmapped" (candidates, and where their children went)`,
    );
  });

  it('reads a tree file from the scratch folder and from the roots, like create_tree', async () => {
    const inline = await translate({ path: 'screens/specs/ui', tree: TEAM_BY_ROLES });
    expect(await translate({ path: 'screens/specs/ui', file: 'team.json' })).toEqual(
      inline,
    );
    expect(
      await translate({ project: PROJECT, specId: 'ui', file: 'team-roles.json' }),
    ).toEqual(await translate({ project: PROJECT, specId: 'ui', tree: TEAM_BY_ROLES }));
  });
});

describe('shape mistakes (decision 24)', () => {
  const BAD: Json = {
    kind: 'nope',
    children: [{ role: 'button', extra: 1 }, { emphasis: 'huge' }, {}],
  };

  it('lists every problem at once, by node, for an inline tree', async () => {
    const error = await failure({ path: 'screens/specs/ui', tree: BAD });
    expect(error.code).toBe('invalid-arguments');
    const problems = error.problems as { node: string; message: string }[];
    expect(problems.map((p) => p.node)).toEqual(
      expect.arrayContaining(['tree', 'tree.children[0]', 'tree.children[1]']),
    );
    expect(problems.length).toBeGreaterThanOrEqual(4);
    for (const p of problems) {
      expect(typeof p.node).toBe('string');
      expect(typeof p.message).toBe('string');
    }
    expect(error.message).toContain(`${problems.length} problems`);
  });

  it('lists the roles and the kinds when one was unknown', async () => {
    const error = await failure({
      path: 'screens/specs/ui',
      tree: { kind: 'nope', children: [{ role: 'nope' }] },
    });
    const available = error.available as { roles: string[]; kinds: string[] };
    expect(available.roles).toContain('button');
    expect(available.kinds).toContain('screen');
  });

  it('checks an inline tree before it reads the libraries', async () => {
    const error = await failure({ project: 'nobody', tree: { kind: 'nope' } });
    expect(error.code).toBe('invalid-arguments');
    expect(error.problems).toBeDefined();
  });

  it('lists the roles and kinds when the cap left problems out', async () => {
    const many = {
      kind: 'screen',
      children: Array.from({ length: 150 }, () => ({ extra: 1 })),
    };
    const error = await failure({ path: 'screens/specs/ui', tree: many });
    expect(error.omitted as number).toBeGreaterThan(0);
    expect(error.available).toBeDefined();
  });

  it('has no available list when nothing unknown was named', async () => {
    const error = await failure({
      path: 'screens/specs/ui',
      tree: { kind: 'screen', extra: 1 },
    });
    expect(error.code).toBe('invalid-arguments');
    expect(error).not.toHaveProperty('available');
  });

  it('gives the same problems for a file as for an inline tree', async () => {
    const broken = { kind: 'screen', role: 'nope', extra: 1 };
    const inline = await failure({ path: 'screens/specs/ui', tree: broken });
    const file = await failure({ path: 'screens/specs/ui', file: 'broken.json' });
    expect(file).toEqual(inline);
  });

  it.each<[string, string]>([
    ['outside the roots', '../outside.json'],
    ['missing', 'missing.json'],
    ['not .json', 'team.txt'],
    ['not JSON', 'not-json.json'],
  ])('a file %s gives the error create_tree gives', async (_name, file) => {
    const mine = await failure({ path: 'screens/specs/ui', file });
    const theirs = await plan(ws.mcp, [
      ADD_CONTAINER,
      { op: 'create_tree', container: '$c', file },
    ]);
    expect(theirs.valid).toBe(false);
    expect(mine.code).toBe(theirs.errors![0]!.code);
    expect(mine.code).not.toBe('invalid-batch');
  });
});

describe('what a library lacks is never an error (decision 8)', () => {
  it('a library with no accessibility, usage, description and package gives an answer', async () => {
    const path = copyUi('bare', (spec) => {
      delete spec.patterns;
      delete spec.description;
      const layers = spec.layers as Json[];
      for (const layer of layers) {
        for (const type of layer.annotationTypes as Json[]) {
          delete type.accessibility;
          delete type.usage;
          delete type.description;
        }
      }
    });
    const answer = await translate({ path, tree: TEAM_BY_ROLES });
    expect(Array.isArray(answer.trees)).toBe(true);
    expect(answer.libraries.map((l) => l.spec)).toEqual(['ui']);
  });

  it('a role tree whose every node is unmapped gives trees: []', async () => {
    const answer = await translate({
      path: 'screens/specs/ui',
      tree: { type: 'nobody/nothing', children: [{ type: 'nobody/else' }] },
    });
    expect(answer.trees).toEqual([]);
    expect(answer.unmapped).toHaveLength(2);
    expect(answer.hint).toContain('2 node(s) had no type');
  });
});

describe.each(SCREEN_LIBRARIES)('on the library $id', (lib) => {
  const folder = `screens/specs/${lib.id}`;

  it.each(Object.keys(SAMPLES(lib)))(
    'the answer of "%s" is the one the model gives',
    async (name) => {
      const sample = SAMPLES(lib)[name]!;
      const answer = await translate({ path: folder, tree: sample });
      const rest: Json = { ...answer };
      delete rest.hint;
      expect(rest).toEqual(json(translateRoles(sample, [searchLibrary(lib)])));
    },
  );

  it.each(Object.keys(SAMPLES(lib)))(
    'each tree of "%s" is created by create_tree without an error',
    async (name) => {
      const answer = await translate({ path: folder, tree: SAMPLES(lib)[name]! });
      for (const entry of answer.trees) {
        const result = await plan(ws.mcp, [ADD_CONTAINER, tree_('$c', entry.tree)]);
        expect(result.errors ?? [], `${name}: ${JSON.stringify(result.errors)}`).toEqual(
          [],
        );
        expect(result.valid).toBe(true);
      }
    },
  );

  it('gives the same trees by path and by project', async () => {
    for (const sample of Object.values(SAMPLES(lib))) {
      const byPath = await translate({ path: folder, tree: sample });
      const byProject = await translate({
        project: PROJECT,
        specId: lib.id,
        tree: sample,
      });
      expect(byProject).toEqual(byPath);
    }
  });
});

describe('a project with ui and blocks applied', () => {
  it('translates over both libraries in the applied order', async () => {
    const answer = await translate({ project: PROJECT, tree: TEAM_BY_ROLES });
    expect(answer.libraries.map((l) => l.spec)).toEqual(['ui', 'blocks']);
    expect(json(answer)).toEqual({
      ...json(translateRoles(TEAM_BY_ROLES, [searchLibrary(UI), searchLibrary(BLOCKS)])),
      ...(answer.hint === undefined ? {} : { hint: answer.hint }),
    });
  });

  it('specId restricts the translation to one library', async () => {
    const answer = await translate({
      project: PROJECT,
      specId: 'blocks',
      tree: TEAM_BY_ROLES,
    });
    expect(answer.libraries.map((l) => l.spec)).toEqual(['blocks']);
    for (const m of answer.mapped) expect(String(m.type)).toMatch(/^blocks\//);
  });
});

describe('nothing is written', () => {
  it('leaves the project folder and the package folder as they were', async () => {
    const before = snapshot(ws.dir);
    const packages = snapshot(resolve(UI.dir));
    await translate({ project: PROJECT, tree: TEAM_BY_ROLES });
    await translate({ path: 'screens/specs/ui', file: 'team.json' });
    await failure({ project: PROJECT, tree: { kind: 'nope' } });
    expect(snapshot(ws.dir)).toEqual(before);
    expect(snapshot(resolve(UI.dir))).toEqual(packages);
  });
});

describe('the description (owner decision 5)', () => {
  it('says what a role tree is and returns, and not when to use the tool', async () => {
    const tools = await ws.mcp.client.listTools();
    const tool = tools.tools.find((t) => t.name === 'translate_roles')!;
    expect(tool.annotations?.readOnlyHint).toBe(true);
    const text = tool.description!;
    for (const word of [
      'role tree',
      '`trees`',
      '`mapped`',
      '`source`',
      '`unmapped`',
      '`types`',
      '`otherwise`',
      'nothing',
    ])
      expect(text).toContain(word);
    expect(text).not.toMatch(/\b(always|prefer|instead of)\b/i);
  });
});
