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
import { DESIGN_RULES, DESIGN_TOPICS, rulesOfTopic } from '../../src/model';
import { MUST_SHOULD_SENTENCE } from '../../src/model/design/guideText';
import {
  SCREEN_LIBRARIES,
  retargetPatterns,
  type ScreenLibrary,
} from '../support/screenLibraries';
import { acceptAllAndApply, errorOf, ok, propose } from './proposalSupport';
import { connect, type Connection } from './workspace';

// `get_design_guidance` (stage #3585, DG5, decisions 5, 19 and 20), through the MCP as an agent uses it: the
// arguments and their errors, the libraries in scope, and each mode. The two shared libraries of #3584 are
// read by `path` and applied to a project; the values equal the ones `resolveFixtures.test.ts` pins.

type Json = Record<string, unknown>;

interface Rule {
  id: string;
  severity: 'must' | 'should';
  text: string;
  params?: Record<string, number>;
  audit?: string[];
  inputs?: Record<string, Record<string, string>>;
  unknown?: string[];
  changes?: {
    spec: string;
    reason: string;
    off?: true;
    params?: Record<string, number>;
    audited?: false;
  }[];
  spec?: string;
  why?: string;
  topic?: string;
  check?: string;
  good?: string;
  bad?: string;
  reference?: string;
  score?: number;
}

interface Library {
  spec: string;
  name: string;
  declared: boolean;
  spacing?: {
    scale: { values: number[]; tokens?: string[]; base?: number; source: string };
    screenMargin: Json & { source: string };
  };
  typography?: {
    roles: { name: string; size: number; token: string }[];
    sizes: number[];
    source: string;
  };
  actions?: { primary: Json[]; source: string };
  rules?: { own: Json[]; changes: Record<string, Json> };
  documents: { id: string; name: string; topics: string[] }[];
  missing?: string[];
  hint?: string;
}

interface Guidance {
  topics?: { id: string; name: string; rules: number; must: number }[];
  libraries: Library[];
  guide?: string;
  hint?: string;
  topic?: { id: string; name: string; summary: string };
  rules?: Rule[];
  rule?: Rule;
  query?: string;
  matches?: Rule[];
  spec?: string;
  design?: Json | null;
  sources?: Record<string, string>;
  missing?: string[];
}

let root: string;
let mcp: Connection;
let counter = 0;

const UI = SCREEN_LIBRARIES[0] as ScreenLibrary;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-design-guidance-'));
  mkdirSync(join(root, 'specializations'));
  for (const lib of SCREEN_LIBRARIES)
    cpSync(resolve(lib.dir), join(root, 'specializations', lib.id), { recursive: true });
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

const guidance = async (args: Json): Promise<Guidance> =>
  ok(await mcp.call<Guidance>('get_design_guidance', args));

const failure = async (args: Json) =>
  errorOf(await mcp.call('get_design_guidance', args));

/** A new project with the libraries applied in this order. */
async function projectWith(...ids: string[]): Promise<string> {
  const name = `design-${++counter}`;
  ok(await mcp.call('create_project', { path: `projetos/${name}`, name }));
  if (ids.length > 0) {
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
  }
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
  if (typeof spec.id === 'string' && spec.id !== lib.id)
    retargetPatterns(dir, lib.id, spec.id);
  return `specializations/${folder}`;
}

describe('the arguments (decision 19)', () => {
  it.each<[string, Json, string]>([
    [
      'path with project',
      { path: 'specializations/ui', project: 'x' },
      '`path` cannot go with `project` or `specId`',
    ],
    [
      'path with specId',
      { path: 'specializations/ui', specId: 'ui' },
      '`path` cannot go with `project` or `specId`',
    ],
    ['specId without project', { specId: 'ui' }, '`specId` needs `project`'],
    [
      'two selectors',
      { topic: 'spacing', query: 'gap' },
      'give at most one of `topic`, `ruleId`, `query` and `draft`',
    ],
    [
      'two selectors with draft',
      { ruleId: 'spacing.scale', draft: true, path: 'specializations/ui' },
      'give at most one of `topic`, `ruleId`, `query` and `draft`',
    ],
    ['limit without query', { limit: 3 }, '`limit` goes only with `query`'],
    [
      'limit above 20',
      { query: 'gap', limit: 21 },
      '`limit` is a whole number from 1 to 20',
    ],
    [
      'limit below 1',
      { query: 'gap', limit: 0 },
      '`limit` is a whole number from 1 to 20',
    ],
    [
      'draft without a library',
      { draft: true },
      '`draft` needs exactly one library: `path`, or `project` and `specId`',
    ],
  ])('%s is invalid-arguments', async (_name, args, message) => {
    const error = await failure(args);
    expect(error.code).toBe('invalid-arguments');
    expect(error.message).toBe(message);
  });

  it('draft on a project with two libraries and no specId is invalid-arguments', async () => {
    const project = await projectWith('ui', 'blocks');
    const error = await failure({ project, draft: true });
    expect(error.code).toBe('invalid-arguments');
    expect(error.message).toBe(
      '`draft` needs exactly one library: `path`, or `project` and `specId`',
    );
  });

  it('a lib. rule declared by two libraries in scope is invalid-arguments, and a specId settles it', async () => {
    const ui = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
    copyLibrary(ui, 'ui-twin', (spec) => {
      spec.id = 'ui-twin';
    });
    const project = await projectWith('ui', 'ui-twin');
    const error = await failure({ project, ruleId: 'lib.list-gap' });
    expect(error.code).toBe('invalid-arguments');
    expect(error.message).toContain('more than one library');
    const one = await guidance({ project, specId: 'ui-twin', ruleId: 'lib.list-gap' });
    expect(one.rule).toMatchObject({ id: 'lib.list-gap', spec: 'ui-twin' });
  });

  it('a specId the project does not apply is not-found with the applied ones', async () => {
    const project = await projectWith('ui');
    const error = await failure({ project, specId: 'nope' });
    expect(error.code).toBe('not-found');
    expect(error.applied).toEqual(['notes', 'ui']);
  });

  it('is read-only', async () => {
    const { tools } = await mcp.client.listTools();
    const tool = tools.find((t) => t.name === 'get_design_guidance');
    expect(tool?.annotations?.readOnlyHint).toBe(true);
  });
});

describe('the description (decision 5)', () => {
  it('has the sentence of decision 5 and says the values come with their source', async () => {
    const { tools } = await mcp.client.listTools();
    const description =
      tools.find((t) => t.name === 'get_design_guidance')?.description ?? '';
    expect(description).toContain(MUST_SHOULD_SENTENCE);
    expect(description).toContain('`source`');
  });

  it('get_specialization points to the tool', async () => {
    const { tools } = await mcp.client.listTools();
    const description = tools.find((t) => t.name === 'get_specialization')?.description;
    expect(description).toContain('get_design_guidance');
  });
});

describe('no selector', () => {
  it('without a library gives the twelve topics with their counts, no libraries, the guide and a hint', async () => {
    const result = await guidance({});
    expect(result.libraries).toEqual([]);
    expect(result.guide).toBe('mapping-docs://DESIGN-GUIDE.md');
    expect(result.hint).toEqual(expect.any(String));
    expect(result.topics).toEqual(
      DESIGN_TOPICS.map((t) => ({
        id: t.id,
        name: t.name,
        rules: rulesOfTopic(t.id).length,
        must: rulesOfTopic(t.id).filter((r) => r.severity === 'must').length,
      })),
    );
    const total = result.topics!.reduce((n, t) => n + t.rules, 0);
    expect(total).toBe(DESIGN_RULES.filter((r) => r.retired !== true).length);
  });

  it('with a project gives every applied library, in the applied order', async () => {
    const project = await projectWith('blocks', 'ui');
    const result = await guidance({ project });
    expect(result.libraries.map((l) => l.spec)).toEqual(['notes', 'blocks', 'ui']);
    const only = await guidance({ project, specId: 'ui' });
    expect(only.libraries.map((l) => l.spec)).toEqual(['ui']);
  });

  it('a project with no library of its own gives only the notes one every project applies', async () => {
    const project = await projectWith();
    expect((await guidance({ project })).libraries.map((l) => l.spec)).toEqual(['notes']);
  });
});

const EXPECTED: Record<string, (library: Library) => void> = {
  ui: (library) => {
    expect(library.declared).toBe(true);
    expect(library.spacing!.scale).toMatchObject({
      values: [4, 8, 12, 16, 24, 32],
      tokens: ['space-4', 'space-8', 'space-12', 'space-16', 'space-24', 'space-32'],
      source: 'declared',
    });
    expect(library.spacing!.screenMargin).toMatchObject({
      source: 'declared',
      by: 'window',
      values: {
        compact: { value: 16, token: 'space-16' },
        medium: { value: 16, token: 'space-16' },
        expanded: { value: 24, token: 'space-24' },
      },
    });
    expect(library.typography).toMatchObject({
      sizes: [12, 14, 16, 20, 28],
      source: 'declared',
    });
    expect(library.typography!.roles.map((r) => [r.name, r.size, r.token])).toEqual([
      ['type-display', 28, 'type-display'],
      ['type-title', 20, 'type-title'],
      ['type-body', 16, 'type-body'],
      ['type-label', 14, 'type-label'],
      ['type-caption', 12, 'type-caption'],
    ]);
    expect(library.actions).toEqual({
      source: 'declared',
      primary: [
        { type: 'button', where: { variant: ['primary'] } },
        { type: 'floating-action' },
      ],
    });
    expect(library.missing ?? []).toEqual([]);
    expect(library.hint).toBeUndefined();
    expect(library.rules!.own.map((r) => r.id)).toEqual(['lib.list-gap']);
    expect(Object.keys(library.rules!.changes)).toEqual([
      'typography.max-sizes',
      'alignment.center-short-only',
    ]);
    expect(library.documents).toEqual([
      {
        id: 'conventions',
        name: expect.any(String),
        topics: ['spacing', 'layout', 'components'],
      },
      { id: 'content', name: expect.any(String), topics: ['content'] },
    ]);
  },
  blocks: (library) => {
    expect(library.declared).toBe(false);
    expect(library.spacing!.scale).toMatchObject({
      values: [2, 6, 8],
      source: 'components',
    });
    expect(library.spacing!.scale.tokens).toBeUndefined();
    expect(library.spacing!.screenMargin.source).toBe('default');
    expect(library.spacing!.screenMargin.byWidth).toEqual({
      breakpoint: 600,
      narrow: 16,
      wide: 24,
    });
    expect(library.typography).toMatchObject({
      roles: [],
      sizes: [10, 12, 15],
      source: 'components',
    });
    expect(library.actions).toEqual({
      source: 'types',
      primary: [{ type: 'action', where: { tone: ['solid'] } }],
    });
    expect(library.missing).toEqual([
      'spacing.scale',
      'spacing.screenMargin',
      'typography.roles',
      'actions.primary',
    ]);
    expect(library.hint).toContain('draft: true');
    expect(library.rules).toEqual({ own: [], changes: {} });
    expect(library.documents).toEqual([]);
  },
};

describe.each(SCREEN_LIBRARIES)('the shared library $id', (lib: ScreenLibrary) => {
  it('by path gives the values the inference pins, each with its source', async () => {
    const result = await guidance({ path: `specializations/${lib.id}` });
    expect(result.libraries).toHaveLength(1);
    expect(result.libraries[0]!.spec).toBe(lib.id);
    EXPECTED[lib.id]!(result.libraries[0]!);
  });

  it('applied to a project gives the same values', async () => {
    const project = await projectWith(lib.id);
    const result = await guidance({ project });
    const mine = result.libraries.filter((l) => l.spec === lib.id);
    expect(mine).toHaveLength(1);
    EXPECTED[lib.id]!(mine[0]!);
    const byId = await guidance({ project, specId: lib.id });
    expect(byId.libraries).toEqual(mine);
  });

  it('a topic and a rule carry the library values the rules read, with the source', async () => {
    const result = await guidance({
      path: `specializations/${lib.id}`,
      ruleId: 'spacing.scale',
    });
    expect(result.rule!.inputs).toEqual({
      [lib.id]: {
        'spacing.scale': lib.nature === 'rich' ? 'declared' : 'components',
      },
    });
    expect(result.libraries[0]!.spacing!.scale.values.length).toBeGreaterThan(0);
    expect(result.libraries[0]!.typography).toBeUndefined();
  });

  it('draft: true gives a section, its sources and what is missing', async () => {
    const result = await guidance({
      path: `specializations/${lib.id}`,
      draft: true,
    });
    expect(result.spec).toBe(lib.id);
    expect(Object.keys(result.sources!)).toEqual([
      'spacing.scale',
      'spacing.screenMargin',
      'typography.roles',
      'actions.primary',
    ]);
    expect(result.hint).toContain('validate_specialization');
    if (lib.nature === 'bare') {
      expect(result.design).toEqual({
        spacing: { scale: [2, 6, 8] },
        actions: { primary: [{ type: 'action', where: { tone: ['solid'] } }] },
      });
      expect(result.missing).toEqual(['spacing.screenMargin', 'typography.roles']);
    } else {
      expect(result.missing).toEqual([]);
    }
  });
});

describe('a library with less than it could have is never an error', () => {
  it('a version 1 specialization with no component and no tokens', async () => {
    const dir = join(root, 'specializations', 'v1');
    mkdirSync(dir);
    writeFileSync(
      join(dir, 'v1.spec.json'),
      JSON.stringify({
        format: 'mapping-spec',
        formatVersion: 1,
        id: 'v1',
        name: 'Version one',
        version: 1,
        layers: [
          {
            id: 'parts',
            name: 'Parts',
            color: '#3D7A5F',
            annotationTypes: [{ id: 'part', name: 'Part', fields: [] }],
          },
        ],
      }),
    );
    const result = await guidance({ path: 'specializations/v1' });
    const library = result.libraries[0]!;
    expect(library.declared).toBe(false);
    expect(library.spacing!.scale.source).toBe('default');
    expect(library.spacing!.scale.base).toBe(4);
    expect(library.spacing!.screenMargin.source).toBe('default');
    expect(['default', 'unknown']).toContain(library.typography!.source);
    expect(['default', 'unknown']).toContain(library.actions!.source);
    expect(library.missing!.length).toBeGreaterThan(0);
    for (const mode of [{ topic: 'spacing' }, { query: 'gap' }, { draft: true }]) {
      await guidance({ path: 'specializations/v1', ...mode });
    }
  });

  it('a component file that does not load only skips the components step', async () => {
    const path = copyLibrary(UI, 'ui-broken', (spec) => {
      delete spec.design;
    });
    writeFileSync(join(root, path, 'components', 'screen.component.json'), '{ not json');
    const result = await guidance({ path });
    expect(result.libraries[0]!.spacing!.scale.source).toBe('tokens');
  });

  it('a project applying a single-file specialization (no package)', async () => {
    const name = `design-${++counter}`;
    ok(await mcp.call('create_project', { path: `projetos/${name}`, name }));
    const proposed = await propose(mcp, name, [
      { op: 'apply_specialization', file: 'specializations/v1/v1.spec.json' },
    ]);
    expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
    acceptAllAndApply(join(root, 'projetos', name), proposed.proposal.id);
    const result = await guidance({ project: name });
    expect(result.libraries.map((l) => l.spec)).toEqual(['notes', 'v1']);
  });

  it('blocks has no design, no tokens and bare components, and every mode answers', async () => {
    const path = 'specializations/blocks';
    for (const mode of [
      {},
      { topic: 'typography' },
      { ruleId: 'color.tokens-only' },
      { query: 'color' },
    ]) {
      await guidance({ path, ...mode });
    }
  });
});

describe('topic', () => {
  it('gives the library own rules first, then the generic ones in the order of the index', async () => {
    const result = await guidance({ path: 'specializations/ui', topic: 'spacing' });
    expect(result.topic).toMatchObject({ id: 'spacing', name: 'Spacing' });
    expect(result.topic!.summary).toEqual(expect.any(String));
    const ids = result.rules!.map((r) => r.id);
    expect(ids[0]).toBe('lib.list-gap');
    expect(result.rules![0]).toMatchObject({
      spec: 'ui',
      severity: 'should',
      text: 'The members of a list are 8 apart and the sections around it are 24 apart.',
      why: 'The space inside a group stays smaller than the space between groups.',
    });
    expect(ids.slice(1)).toEqual(rulesOfTopic('spacing').map((r) => r.id));
  });

  it('a generic rule is compact: severity, text, default params, audit, inputs, and no long text', async () => {
    const result = await guidance({ topic: 'spacing' });
    const proximity = result.rules!.find((r) => r.id === 'spacing.proximity')!;
    expect(proximity).toEqual({
      id: 'spacing.proximity',
      severity: 'should',
      text: 'The space inside a group is smaller than the space between groups, by a ratio of at least 1.5.',
      params: { minRatio: 1.5 },
      audit: ['spacing-proximity'],
    });
    const scale = result.rules!.find((r) => r.id === 'spacing.scale')!;
    expect(scale.inputs).toBeUndefined();
    expect(result.rules!.every((r) => r.why === undefined)).toBe(true);
    const contrast = (await guidance({ topic: 'accessibility' })).rules!.find(
      (r) => r.id === 'accessibility.accessible-name',
    )!;
    expect(contrast.audit).toEqual(['accessible-label-missing']);
  });

  it('lists each library change with its reason, and params stay the generic defaults', async () => {
    const result = await guidance({
      path: 'specializations/ui',
      topic: 'typography',
    });
    const maxSizes = result.rules!.find((r) => r.id === 'typography.max-sizes')!;
    expect(maxSizes.params).toEqual({ max: 4 });
    expect(maxSizes.changes).toEqual([
      {
        spec: 'ui',
        reason: 'An overview screen adds a display size to the four of a regular screen.',
        params: { max: 5 },
      },
    ]);
    const alignment = await guidance({
      path: 'specializations/ui',
      topic: 'alignment',
    });
    expect(
      alignment.rules!.find((r) => r.id === 'alignment.center-short-only')!.changes,
    ).toEqual([
      {
        spec: 'ui',
        reason: 'An empty state centers its whole block, whatever its length.',
        off: true,
      },
    ]);
  });

  it('gives the source of each library value a rule reads, and the unknown ones', async () => {
    const result = await guidance({
      path: 'specializations/blocks',
      topic: 'typography',
    });
    const roles = result.rules!.find((r) => r.id === 'typography.roles-only')!;
    expect(roles.inputs).toEqual({ blocks: { 'typography.roles': 'components' } });
    const unknown = await guidance({ path: 'specializations/v1', topic: 'hierarchy' });
    const one = unknown.rules!.find((r) => r.id === 'hierarchy.one-primary-action')!;
    expect(Object.keys(one.inputs?.v1 ?? {})).toEqual(['actions.primary']);
    if (one.inputs!.v1!['actions.primary'] === 'unknown') {
      expect(one.unknown).toEqual({ v1: ['actions.primary'] });
    }
  });

  it('the libraries carry only the values the topic reads and the documents of the topic', async () => {
    const result = await guidance({ path: 'specializations/ui', topic: 'content' });
    const library = result.libraries[0]!;
    expect(library.spacing).toBeUndefined();
    expect(library.typography).toBeUndefined();
    expect(library.actions).toBeUndefined();
    expect(library.documents.map((d) => d.id)).toEqual(['content']);
  });

  it('an unknown topic is not-found with the twelve ids', async () => {
    const error = await failure({ topic: 'sparkles' });
    expect(error.code).toBe('not-found');
    expect(error.available as string[]).toEqual(DESIGN_TOPICS.map((t) => t.id));
  });

  it('a must rule a library turned off still comes, with its sentence, severity, default params and the change', async () => {
    const path = copyLibrary(UI, 'ui-off', (spec) => {
      (spec.design as { rules: Json[] }).rules.push({
        overrides: 'color.text-contrast',
        off: true,
        reason: 'The brand palette is checked by the design team.',
      });
    });
    const generic = DESIGN_RULES.find((r) => r.id === 'color.text-contrast')!;
    const result = await guidance({ path, topic: 'color' });
    const rule = result.rules!.find((r) => r.id === 'color.text-contrast')!;
    expect(rule).toMatchObject({
      id: 'color.text-contrast',
      severity: 'must',
      text: generic.text,
      changes: [
        {
          spec: 'ui',
          reason: 'The brand palette is checked by the design team.',
          off: true,
        },
      ],
    });
    expect(rule.params).toEqual(
      Object.keys(generic.params).length === 0 ? undefined : generic.params,
    );
    const full = await guidance({ path, ruleId: 'color.text-contrast' });
    expect(full.rule!.severity).toBe('must');
    expect(full.rule!.changes![0]).toMatchObject({ off: true });
  });
});

describe('ruleId', () => {
  it('gives the full generic rule, with the reference on a must rule', async () => {
    const result = await guidance({ ruleId: 'color.text-contrast' });
    expect(result.rule).toMatchObject({
      id: 'color.text-contrast',
      topic: 'color',
      severity: 'must',
    });
    for (const key of ['why', 'check', 'good', 'bad', 'reference'] as const)
      expect(result.rule![key], key).toEqual(expect.any(String));
    const should = await guidance({ ruleId: 'spacing.proximity' });
    expect(should.rule!.reference).toBeUndefined();
    expect(should.rule!.why).toEqual(expect.any(String));
  });

  it('a lib. id gives the library rule', async () => {
    const result = await guidance({
      path: 'specializations/ui',
      ruleId: 'lib.list-gap',
    });
    expect(result.rule).toMatchObject({
      id: 'lib.list-gap',
      spec: 'ui',
      topic: 'spacing',
      severity: 'should',
      why: 'The space inside a group stays smaller than the space between groups.',
    });
  });

  it('a lib. id without a library in scope is invalid-arguments', async () => {
    const error = await failure({ ruleId: 'lib.list-gap' });
    expect(error.code).toBe('invalid-arguments');
    expect(error.message).toBe(
      'a `lib.` rule needs a library in scope: give `project` or `path`',
    );
  });

  it('an unknown lib. id is not-found with the own rules of the libraries', async () => {
    const error = await failure({ path: 'specializations/ui', ruleId: 'lib.nope' });
    expect(error.code).toBe('not-found');
    expect(error.available as string[]).toEqual(['lib.list-gap']);
  });

  it('an unknown id of a topic gives the ids of that topic', async () => {
    const error = await failure({ ruleId: 'spacing.nope' });
    expect(error.code).toBe('not-found');
    expect(error.available as string[]).toEqual(rulesOfTopic('spacing').map((r) => r.id));
  });

  it('an unknown id with no topic gives the twelve topic ids', async () => {
    const error = await failure({ ruleId: 'nope' });
    expect(error.code).toBe('not-found');
    expect(error.available as string[]).toEqual(DESIGN_TOPICS.map((t) => t.id));
  });
});

describe('query (decision 20)', () => {
  it('answers a question with rule ids, the score and why', async () => {
    const result = await guidance({ query: 'can I have two main buttons' });
    expect(result.query).toBe('can I have two main buttons');
    expect(result.matches![0]).toMatchObject({
      id: 'hierarchy.one-primary-action',
      topic: 'hierarchy',
      severity: expect.any(String),
      text: expect.any(String),
      why: expect.any(String),
      score: expect.any(Number),
    });
    expect(result.matches!.length).toBeLessThanOrEqual(5);
  });

  it('limit caps the matches', async () => {
    const result = await guidance({ query: 'space', limit: 2 });
    expect(result.matches).toHaveLength(2);
    const more = await guidance({ query: 'space', limit: 20 });
    expect(more.matches!.length).toBeGreaterThan(5);
  });

  it('a library own rule comes before a generic one on a tie', async () => {
    const result = await guidance({
      path: 'specializations/ui',
      query: 'members of a list',
    });
    expect(result.matches![0]!.id).toBe('lib.list-gap');
    expect(result.matches![0]!.spec).toBe('ui');
  });

  it('a question of only stop words has no match and a hint to list the topics', async () => {
    const result = await guidance({ query: 'how is the what of my' });
    expect(result.matches).toEqual([]);
    expect(result.hint).toContain('topic');
  });
});

describe('draft (decision 17)', () => {
  it('the draft of ui without design, pasted into the file, passes validate_specialization', async () => {
    const path = copyLibrary(UI, 'ui-draft', (spec) => {
      delete spec.design;
    });
    const draft = await guidance({ path, draft: true });
    expect(draft.design).not.toBeNull();
    expect(draft.sources).toMatchObject({
      'spacing.scale': 'tokens',
      'typography.roles': 'tokens',
      'actions.primary': 'types',
    });
    expect(draft.missing).toEqual(['spacing.screenMargin']);
    const spec = JSON.parse(readFileSync(join(root, path, UI.specFile), 'utf8')) as Json;
    spec.design = draft.design;
    const result = ok(
      await mcp.call<{ valid: boolean; errors: unknown[] }>('validate_specialization', {
        text: JSON.stringify(spec),
      }),
    );
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('works on a project by project + specId', async () => {
    const project = await projectWith('blocks');
    const draft = await guidance({ project, specId: 'blocks', draft: true });
    expect(draft.spec).toBe('blocks');
    expect(draft.design).toEqual({
      spacing: { scale: [2, 6, 8] },
      actions: { primary: [{ type: 'action', where: { tone: ['solid'] } }] },
    });
  });

  it('a library with nothing to draft gives design null with the missing values', async () => {
    const draft = await guidance({ path: 'specializations/v1', draft: true });
    expect(draft.design).toBeNull();
    expect(draft.missing!.length).toBe(4);
  });
});
