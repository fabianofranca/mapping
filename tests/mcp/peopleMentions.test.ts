import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPerson,
  personFilePath,
  projectIndex,
  serialize,
  serializePerson,
  type Project,
} from '../../src/model';
import { runBatch, type BatchIo } from '../../mcp/batch';
import { projectSizeDifferences } from '../../mcp/drawings';
import { Refs } from '../../mcp/items';
import type { Operation } from '../../mcp/operations';
import { createServer } from '../../mcp/server';
import { Roots } from '../../mcp/paths';
import { drawingKeyOfLoaded, findProject, loadProject } from '../../mcp/projects';
import {
  BAR_COMPONENT_JSON,
  BAR_EMAIL,
  BAR_MENTION,
  BAR_SPEC,
  BAR_SPEC_JSON,
  barLibrary,
} from '../support/barNamesLibrary';
import { HUMAN, seedThread } from './threadSupport';
import { peopleLibrary, SPEC_ID } from '../support/peopleMentionsLibrary';

// The MCP reads the project's people (stage #4149, MN3, decisions 3 and 14): `get_project.people` lists them, the
// renders and the batch layout draw `@Name` and the names of a `person` field with the same text as the app, and a
// `person` value that is not an email is refused. The people are read from `people/` and the conversations.

const AT = '2026-12-01T10:00:00.000Z';
const ANA = 'ana@example.com';
const BRUNO = 'bruno@example.com';
const MARINA = HUMAN.email as string;
const ID_ANA = '11111111-1111-4111-8111-111111111111';
const ID_BRUNO = '22222222-2222-4222-8222-222222222222';
const ID_ANA_RENAMED_AT = '2026-12-02T10:00:00.000Z';

const base = mkdtempSync(join(tmpdir(), 'mapping-people-mentions-'));
const dir = join(base, 'mentions');
const bare = join(base, 'bare');
let client: Client;

function writePerson(id: string, name: string, email: string, at = AT): void {
  const person = createPerson({ id, name, email, role: 'Designer', at });
  mkdirSync(join(dir, 'people'), { recursive: true });
  writeFileSync(join(dir, personFilePath(id)), serializePerson(person));
}

function writeProject(target: string, hug: boolean): void {
  const lib = peopleLibrary({ hug });
  mkdirSync(join(target, 'specs'), { recursive: true });
  cpSync(join('tests/fixtures/people-mentions'), join(target, 'specs', SPEC_ID), {
    recursive: true,
  });
  if (hug) {
    const file = join(target, 'specs', SPEC_ID, 'components', 'card.json');
    const card = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    writeFileSync(
      file,
      JSON.stringify({ ...card, sizing: { width: 'hug', height: 'hug' } }),
    );
  }
  mkdirSync(join(target, 'images'), { recursive: true });
  writeFileSync(join(target, 'images', 'screen.png'), Buffer.from([0]));
  writeFileSync(join(target, 'mapping.json'), serialize(lib.base));
}

async function call<T = Record<string, any>>( // eslint-disable-line @typescript-eslint/no-explicit-any
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; data: T; image: Buffer | null }> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string; data?: string }[];
  const text = content.find((c) => c.type === 'text')?.text ?? '{}';
  const image = content.find((c) => c.type === 'image')?.data;
  return {
    isError: result.isError === true,
    data: JSON.parse(text) as T,
    image: image === undefined ? null : Buffer.from(image, 'base64'),
  };
}

const pngWidth = (png: Buffer): number => png.readUInt32BE(16);

beforeAll(async () => {
  writeProject(dir, true);
  writeProject(bare, false);
  writePerson(ID_ANA, 'Ana', ANA);
  writePerson(ID_BRUNO, 'Bruno', BRUNO);
  writeFileSync(join(dir, 'people', 'broken.json'), '{ not json');
  // A conversation by a third author, who has no profile.
  seedThread(dir, {
    anchor: { kind: 'marking', id: 'M1' },
    messages: [{ by: 'human', text: 'Hello' }],
  });

  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

describe('get_project.people', () => {
  it('lists the valid profiles and the conversation author, sorted by name, with no photo', async () => {
    const { data } = await call<{ people: Record<string, unknown>[] }>('get_project', {
      project: 'mentions',
    });
    expect(data.people).toEqual([
      { name: 'Ana', email: ANA, role: 'Designer' },
      { name: 'Bruno', email: BRUNO, role: 'Designer' },
      { name: HUMAN.name, email: MARINA, role: null },
    ]);
  });

  it('gives an empty list for a project without people/', async () => {
    const { data } = await call<{ people: unknown[] }>('get_project', {
      project: 'bare',
    });
    expect(data.people).toEqual([]);
  });
});

const CARD = (summary: string, extra: Record<string, unknown> = {}) => [
  { op: 'add_container', as: '$screen', width: 900, height: 600, background: '#FFFFFF' },
  {
    op: 'create_marking',
    as: '$card',
    container: '$screen',
    rect: { x: 10, y: 10, width: 240, height: 96 },
    annotation: {
      type: `${SPEC_ID}/review-card`,
      values: { summary, ...extra },
    },
  },
];

async function widthOf(project: string, summary: string): Promise<number> {
  const out = await call('render_marking', {
    project,
    ref: '$card',
    operations: CARD(summary),
    padding: 0,
    zoom: 1,
  });
  expect(out.isError, JSON.stringify(out.data)).toBe(false);
  expect(out.image).not.toBeNull();
  return pngWidth(out.image!);
}

describe('render_marking draws the people', () => {
  it('draws a mention of Ana as @Ana (the width of the text "@Ana", not of the email)', async () => {
    const mention = await widthOf('mentions', `Ask @[${ANA}]`);
    const plain = await widthOf('mentions', 'Ask @Ana');
    const email = await widthOf('bare', `Ask @[${ANA}]`);
    expect(mention).toBe(plain);
    expect(email).toBeGreaterThan(mention);
  });
});

describe('plan_changes with a person value', () => {
  const setOwner = (value: unknown) => CARD('x', { owner: value });

  it('refuses a person value that is not an email', async () => {
    const { data } = await call<{ errors?: { code: string }[] }>('plan_changes', {
      project: 'mentions',
      operations: setOwner('ana'),
    });
    expect(JSON.stringify(data)).toContain('invalid-value');
  });

  it('accepts an email that is not a profile', async () => {
    const { data } = await call<{ errors?: unknown[] }>('plan_changes', {
      project: 'mentions',
      operations: setOwner(BRUNO.replace('bruno', 'dario')),
    });
    expect(JSON.stringify(data)).not.toContain('invalid-value');
  });
});

describe('the drawing key follows the people', () => {
  it('changes after a profile file changes on disk', async () => {
    const roots = new Roots([base]);
    const before = drawingKeyOfLoaded(
      await loadProject(roots, await findProject(roots, 'mentions')),
    );
    writePerson(ID_ANA, 'Ana Maria', ANA, ID_ANA_RENAMED_AT);
    const after = drawingKeyOfLoaded(
      await loadProject(roots, await findProject(roots, 'mentions')),
    );
    expect(before).toBeDefined();
    expect(after).toBeDefined();
    expect(after).not.toBe(before);
  });
});

// The batch and the tree read measure with the names (stage #4752, B1, decision 14): the `bar` component of
// `tests/support/barNamesLibrary.ts` keeps a minimum width that follows the text it draws, and its note holds a long
// address that the profile names `Ana`. A batch that moves it to the far edge of the image ends with the box flush
// against that edge at the width of `@Ana`, never at the address's; the project then has no `size-differs`, and
// `get_tree` reads the slot a child is in with the same names.
describe('the batch and get_tree measure with the names', () => {
  const names = join(base, 'names');
  const IMAGE = 1000;
  const io = (): BatchIo => ({
    readSource: () => Promise.reject(new Error('no files')),
    readSpecInput: () => Promise.reject(new Error('no spec input')),
    takenImageFiles: new Set<string>(),
    now: () => new Date(AT),
  });
  const op = (value: Record<string, unknown>): Operation => value as unknown as Operation;
  const markingOf = (p: Project, id: string) => projectIndex(p).markings.get(id)!;

  beforeAll(() => {
    const specDir = join(names, 'specs', BAR_SPEC);
    mkdirSync(join(specDir, 'components'), { recursive: true });
    writeFileSync(join(specDir, `${BAR_SPEC}.spec.json`), JSON.stringify(BAR_SPEC_JSON));
    writeFileSync(
      join(specDir, 'components', 'bar.json'),
      JSON.stringify(BAR_COMPONENT_JSON),
    );
    mkdirSync(join(names, 'images'), { recursive: true });
    writeFileSync(join(names, 'images', 'screen.png'), Buffer.from([0]));
    writeFileSync(join(names, 'mapping.json'), serialize(barLibrary().base));
    const person = createPerson({
      id: ID_ANA,
      name: 'Ana',
      email: BAR_EMAIL,
      role: 'Designer',
      at: AT,
    });
    mkdirSync(join(names, 'people'), { recursive: true });
    writeFileSync(join(names, personFilePath(ID_ANA)), serializePerson(person));
  });

  const operations = (): Operation[] => [
    op({
      op: 'add_container',
      as: '$screen',
      width: IMAGE,
      height: 600,
      background: '#FFFFFF',
    }),
    op({
      op: 'create_marking',
      as: '$bar',
      container: '$screen',
      rect: { x: 20, y: 20, width: 10, height: 10 },
      annotation: { type: `${BAR_SPEC}/bar`, values: { note: BAR_MENTION } },
    }),
    // Asked flush against the far edge: the box slides back by the width the layout gives it.
    op({
      op: 'update_marking',
      marking: '$bar',
      rect: { x: IMAGE - 5, y: 30, width: 10, height: 10 },
    }),
  ];

  async function run() {
    const roots = new Roots([base]);
    const loaded = await loadProject(roots, await findProject(roots, 'names'));
    expect(loaded.people?.get(BAR_EMAIL)).toBe('Ana');
    const result = await runBatch(loaded, operations(), io());
    expect(result.errors).toEqual([]);
    return { loaded, result };
  }

  it('moves a component to the far edge with the width of @Ana and leaves no size-differs', async () => {
    const { loaded, result } = await run();
    const bar = result.project.markings.at(-1)!;
    expect(bar.rect.x + bar.rect.width).toBe(IMAGE);
    // The same batch with the emails (no lookup) gives a wider box: the names are what shrank it.
    const bare = await runBatch({ ...loaded, people: undefined }, operations(), io());
    expect(bare.errors).toEqual([]);
    expect(bar.rect.width).toBeLessThan(bare.project.markings.at(-1)!.rect.width);
    expect(projectSizeDifferences({ ...loaded, project: result.project }).size).toBe(0);
  });

  it('reads the slot of a child the way the names place it', async () => {
    const { loaded, result } = await run();
    const bar = result.project.markings.at(-1)!;
    const child = {
      ...bar,
      id: 'K1',
      parentId: bar.id,
      rect: {
        x: bar.rect.x + bar.rect.width - 25,
        y: bar.rect.y + 5,
        width: 10,
        height: 10,
      },
    };
    const { slot, ...unstored } = child as typeof child & { slot?: string };
    void slot;
    const annotation = result.project.annotations.find((a) => a.markingId === bar.id)!;
    const withChild: Project = {
      ...result.project,
      markings: [...result.project.markings, unstored],
      annotations: [
        ...result.project.annotations,
        { ...annotation, id: 'A_K1', markingId: 'K1', values: { note: 'x' } },
      ],
    };
    writeFileSync(join(names, 'mapping.json'), serialize(withChild));
    try {
      const refs = new Refs({ ...loaded, project: withChild });
      const out = await call<{ trees: { tree: unknown }[] }>('get_tree', {
        project: 'names',
        ref: refs.ref('m', bar.id),
      });
      expect(out.isError, JSON.stringify(out.data)).toBe(false);
      expect(markingOf(withChild, 'K1').parentId).toBe(bar.id);
      expect(JSON.stringify(out.data.trees[0]!.tree)).toContain('"slot":"after"');
    } finally {
      writeFileSync(join(names, 'mapping.json'), serialize(barLibrary().base));
    }
  });
});
