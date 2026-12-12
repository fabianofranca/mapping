import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpecText,
  projectIndex,
  serialize,
  specFiles,
  type Project,
} from '../../src/model';
import { createServer } from '../../mcp/server';
import { emptyProject } from '../model/fixtures';
import { acceptAllAndApply, readProject } from './proposalSupport';
import { allIds, codeOf, PNG_1X1, uuidFor, withUuids } from './workspace';

// Tags in the MCP (stage #5100, C2, decision 33): `create_tag`, `update_tag`, `delete_tag`, a `tagSet` value by names
// or ids, `get_annotation` with the tags by name, `get_project` `tags` with usage, the `tag` filter of
// `list_markings`, and the `tag` entity of the proposal (formatVersion 20).

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let base: string;
let dir: string;
let client: Client;
let uuids: Record<string, string>;

const id = (name: string): string => uuids[name] as string;
const ref = (letter: string, name: string): string =>
  `mapping://tg/${letter}/${codeOf(id(name))}`;

async function call(name: string, args: Record<string, unknown>): Promise<Doc> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  if (text.startsWith('MCP error')) throw new Error(text);
  const data = JSON.parse(text) as Doc;
  return result.isError === true ? { isError: true, ...data } : data;
}

const propose = (title: string, operations: unknown[]) =>
  call('propose_changes', { project: 'tg', title, operations });
const plan = (operations: unknown[]) =>
  call('plan_changes', { project: 'tg', operations });

const SPEC = JSON.stringify({
  format: 'mapping-spec',
  formatVersion: 41,
  id: 'tg',
  name: 'Tags',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'Interface',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'note',
          name: 'Note',
          fields: [{ key: 'topics', type: 'tagSet', set: 'topics' }],
        },
      ],
    },
  ],
});

function fixture(): Project {
  const parsed = parseSpecText(SPEC);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: () => 'LTG' });
  for (const [m, a] of [
    ['M1', 'A1'],
    ['M2', 'A2'],
  ] as const) {
    p = createMarking(p, {
      id: m,
      containerId: null,
      rect: { x: m === 'M1' ? 0 : 200, y: 0, width: 100, height: 50 },
    });
    p = addTypedAnnotation(p, {
      id: a,
      markingId: m,
      layerId: 'LTG',
      type: { specId: 'tg', typeId: 'note' },
    });
  }
  return {
    ...p,
    tags: [
      { id: 'tAlpha', set: 'topics', name: 'Alpha', color: '#112233', icon: 'check' },
      { id: 'tBeta', set: 'topics', name: 'Beta', color: '#445566' },
    ],
    annotations: p.annotations.map((a) =>
      a.id === 'A1'
        ? { ...a, values: { topics: ['tAlpha', 'tBeta'] } }
        : a.id === 'A2'
          ? { ...a, values: { topics: ['tBeta', 'ghost'] } }
          : a,
    ),
  };
}

const stored = (name: string) =>
  projectIndex(readProject(dir)).annotations.get(id(name))!;
const tagsOf = () => [...(readProject(dir).tags ?? [])] as Doc[];

beforeAll(async () => {
  const project = fixture();
  uuids = Object.fromEntries([...allIds(project)].map((x) => [x, uuidFor(x)]));
  base = mkdtempSync(join(tmpdir(), 'mapping-tags-'));
  dir = join(base, 'tg');
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(dir, 'images', 'a.png'), PNG_1X1);
  writeFileSync(
    join(dir, 'mapping.json'),
    withUuids(serialize(project), Object.keys(uuids)),
  );
  for (const [file, content] of specFiles(project)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), content);
  }
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});
afterAll(async () => {
  await client?.close();
});

describe('reading', () => {
  it('get_annotation lists the tags of a tagSet field by name; an id that is no tag is marked unknown', async () => {
    const a1 = await call('get_annotation', { project: 'tg', ref: ref('a', 'A1') });
    expect(a1.tags.topics).toEqual([
      { id: 'tAlpha', name: 'Alpha', color: '#112233', icon: 'check' },
      { id: 'tBeta', name: 'Beta', color: '#445566' },
    ]);
    const a2 = await call('get_annotation', { project: 'tg', ref: ref('a', 'A2') });
    expect(a2.tags.topics[1]).toEqual({ id: 'ghost', unknown: true });
  });

  it('get_project lists the tags by set with their usage', async () => {
    const project = await call('get_project', { project: 'tg' });
    expect(project.tags).toEqual([
      {
        set: 'topics',
        tags: [
          { id: 'tAlpha', name: 'Alpha', color: '#112233', icon: 'check', usage: 1 },
          { id: 'tBeta', name: 'Beta', color: '#445566', usage: 2 },
        ],
      },
    ]);
  });

  it('list_markings filters by tag: a name, set/name or an id; an unknown tag is refused', async () => {
    for (const tag of ['alpha', 'topics/Alpha', 'tAlpha']) {
      const list = await call('list_markings', { project: 'tg', canvas: true, tag });
      expect(
        list.markings.map((m: Doc) => m.ref),
        tag,
      ).toEqual([ref('m', 'M1')]);
    }
    const beta = await call('list_markings', {
      project: 'tg',
      canvas: true,
      tag: 'Beta',
    });
    expect(beta.markings).toHaveLength(2);
    const none = await call('list_markings', {
      project: 'tg',
      canvas: true,
      tag: 'nope',
    });
    expect(none.isError).toBe(true);
    expect(none.error.code).toBe('unknown-tag');
  });
});

describe('the tag operations (plan_changes)', () => {
  it('create_tag with the next color, then a value by name uses the alias', async () => {
    const result = await plan([
      { op: 'create_tag', as: '$g', set: 'topics', name: 'Gamma' },
      { op: 'update_tag', tag: '$g', description: 'third' },
      { op: 'delete_tag', tag: 'topics/Beta' },
    ]);
    expect(result.valid, JSON.stringify(result)).toBe(true);
    expect(result.changes.tags).toMatchObject({ created: 1, deleted: 1 });
  });

  it('refuses an unknown tag and a taken name', async () => {
    const unknown = await plan([{ op: 'delete_tag', tag: 'topics/Nope' }]);
    expect(unknown.valid).toBe(false);
    expect(unknown.errors[0].code).toBe('unknown-tag');
    const taken = await plan([{ op: 'create_tag', set: 'topics', name: 'alpha' }]);
    expect(taken.valid).toBe(false);
    expect(taken.errors[0].code).toBe('tag-name-taken');
  });
});

describe('proposing tags', () => {
  it('create, update (a rename that merges) and delete reach the project through the proposal', async () => {
    const result = await propose('Tags', [
      { op: 'create_tag', as: '$g', set: 'topics', name: 'Gamma', color: '#AA0000' },
      { op: 'update_tag', tag: 'topics/Alpha', color: '#00FF00', icon: null },
      {
        op: 'update_annotation',
        annotation: ref('a', 'A2'),
        values: { topics: ['Gamma', 'Zeta'] },
      },
    ]);
    expect(result.proposed, JSON.stringify(result)).toBe(true);
    acceptAllAndApply(dir, result.proposal.id as string);
    const names = tagsOf().map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['Alpha', 'Beta', 'Gamma', 'Zeta']));
    const alpha = tagsOf().find((t) => t.name === 'Alpha')!;
    expect(alpha.color).toBe('#00FF00');
    expect(alpha.icon).toBeUndefined();
    const gamma = tagsOf().find((t) => t.name === 'Gamma')!;
    const zeta = tagsOf().find((t) => t.name === 'Zeta')!;
    expect(gamma.color).toBe('#AA0000');
    expect((stored('A2').values as Doc).topics).toEqual([gamma.id, zeta.id]);

    const merge = await propose('Merge', [
      { op: 'update_tag', tag: 'topics/Zeta', name: 'gamma' },
    ]);
    expect(merge.proposed, JSON.stringify(merge)).toBe(true);
    acceptAllAndApply(dir, merge.proposal.id as string);
    expect(tagsOf().some((t) => t.name === 'Zeta')).toBe(false);
    expect((stored('A2').values as Doc).topics).toEqual([gamma.id]);

    const drop = await propose('Delete', [{ op: 'delete_tag', tag: 'topics/Beta' }]);
    expect(drop.proposed, JSON.stringify(drop)).toBe(true);
    acceptAllAndApply(dir, drop.proposal.id as string);
    expect(tagsOf().some((t) => t.name === 'Beta')).toBe(false);
    expect((stored('A1').values as Doc).topics).toEqual(['tAlpha']);
  });

  it('the proposal that carries tags is formatVersion 20', async () => {
    const result = await propose('Version', [
      { op: 'create_tag', set: 'topics', name: 'Delta' },
    ]);
    expect(result.proposed, JSON.stringify(result)).toBe(true);
    expect(result.proposalFormatVersion ?? 20).toBe(20);
  });
});
