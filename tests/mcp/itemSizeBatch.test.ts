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
import { serialize } from '../../src/model';
import { prepareBatch } from '../../mcp/changes';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject } from '../../mcp/projects';
import { createServer } from '../../mcp/server';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// CL1 (#5300, delivery #5128, decision 26): the batch (`plan_changes`, `render_container`) agrees with the app on a
// pager slot (`itemSize`): the overflow on the main axis is intended (no `component-overflow`, no "did not fit in the
// slot"), a `"fill"` in a `hug` slot keeps each child's size through `create_tree` and `create_marking` alike, and
// the engine's `itemSize fill inside hug` warning is listed.

type Json = Record<string, unknown>;
const FIXTURE = 'tests/fixtures/materialized-size';
const ITEM_FILL = { type: 'row', gap: 8, padding: 0, itemSize: 'fill' };
const PLAIN_ROW = { type: 'row', gap: 8, padding: 0 };
const HUG_WARNING = "itemSize fill inside hug: using the child's size";

let base: string;
let client: Client;

/** A copy of the `materialized-size` library whose Box has the given width and slot layout (clipped). */
function library(name: string, width: number | 'hug', layout: Json): void {
  const dir = join(base, name);
  cpSync(FIXTURE, dir, { recursive: true });
  const file = join(dir, 'components', 'box.json');
  const box = JSON.parse(readFileSync(file, 'utf8')) as Json;
  const template = box.template as Json;
  const slot = (template.children as Json[])[0] as Json;
  writeFileSync(
    file,
    JSON.stringify({
      ...box,
      sizing: { width, height: 'hug' },
      template: { ...template, children: [{ ...slot, clip: true, layout }] },
    }),
  );
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-itemsize-batch-'));
  library('pager', 300, ITEM_FILL);
  library('plain', 300, PLAIN_ROW);
  library('pager-hug', 'hug', ITEM_FILL);
  for (const name of ['demo']) {
    const dir = join(base, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'mapping.json'),
      serialize(
        projectWithLayer({
          name: 'P',
          now: NOW,
          firstLayer: {
            id: 'cccccccc-0000-4000-8000-000000000001',
            name: 'L',
            color: '#D32F2F',
          },
        }),
      ),
    );
  }
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown>): Promise<Json> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string }[];
  const json = JSON.parse(content.find((c) => c.type === 'text')?.text ?? '{}') as Json;
  expect(result.isError === true, JSON.stringify(json)).toBe(false);
  return json;
}

const apply = (lib: string): Json => ({
  op: 'apply_specialization',
  file: join(base, lib, 'materialized-size.spec.json'),
});
const SCREEN: Json = {
  op: 'add_container',
  as: '$s',
  name: 'Screen',
  width: 1000,
  height: 300,
  background: '#FFFFFF',
};
const label = (text: string): Json => ({
  type: 'materialized-size/label',
  values: { text },
});
const TEXTS = ['Page one', 'Page two', 'Page three'];
const LONGER = [
  'A long first page text of words',
  'A long second page text of words',
  'A long third page text of words',
];
/** `create_tree`: the Box and three pages in one operation. */
const viaTree = (lib: string): Json[] => [
  apply(lib),
  SCREEN,
  {
    op: 'create_tree',
    container: '$s',
    at: { x: 0, y: 0 },
    tree: { type: 'materialized-size/box', as: '$box', children: TEXTS.map(label) },
  },
];
/** `create_marking`: the Box, then each page created inside it. */
const viaMarkings = (lib: string, texts: string[] = TEXTS): Json[] => [
  apply(lib),
  SCREEN,
  {
    op: 'create_marking',
    as: '$box',
    container: '$s',
    rect: { x: 0, y: 0, width: 300, height: 20 },
    annotation: { type: 'materialized-size/box' },
  },
  ...texts.map((text, i) => ({
    op: 'create_marking',
    as: `$p${i}`,
    inside: '$box',
    annotation: label(text),
  })),
];

async function plan(operations: Json[]): Promise<Json> {
  const r = await call('plan_changes', { project: 'demo', operations });
  if (process.env.DUMP)
    writeFileSync(
      '/tmp/claude-0/s/582731523064/scratchpad/plan.txt',
      JSON.stringify([r.summary, r.warnings, r.issues], null, 1),
      { flag: 'a' },
    );
  return r;
}
/** Does the response carry `needle` in its `issues`, `warnings`, `warning` or `notices` (never in the summary)? */
const has = (reply: Json, needle: string): boolean =>
  JSON.stringify([reply.issues, reply.warnings, reply.warning, reply.notices]).includes(
    needle,
  );

describe('P1: a pager overflows its main axis on purpose', () => {
  for (const [name, build] of [
    ['create_tree', viaTree],
    ['create_marking', viaMarkings],
  ] as const) {
    it(`${name}: no component-overflow and no "did not fit in the slot"`, async () => {
      const result = await plan(build('pager'));
      expect(has(result, 'component-overflow')).toBe(false);
      expect(has(result, 'did not fit in the slot')).toBe(false);
    });
  }

  it('a slot without itemSize still reports the overflow (create_marking)', async () => {
    const result = await plan(viaMarkings('plain', LONGER));
    expect(has(result, 'did not fit in the slot')).toBe(true);
  });
});

describe('P2: "fill" in a hug slot keeps each child\'s own size on every path', () => {
  /** The widths of the Box and of its three pages, as the batch leaves them. */
  const widths = async (build: Json[]): Promise<number[]> => {
    const location = await findProject(new Roots([base]), 'demo');
    const { result } = await prepareBatch(
      new Roots([base]),
      location,
      build as unknown as Operation[],
      {
        now: () => Date.parse(NOW),
      },
    );
    expect(result.errors).toEqual([]);
    if (process.env.DUMP)
      writeFileSync(
        '/tmp/claude-0/s/582731523064/scratchpad/dump.txt',
        (process.env.DUMPN ?? '') +
          JSON.stringify(result.project.markings.map((m) => m.rect)) +
          '\n',
        { flag: 'a' },
      );
    return result.project.markings.map((m) => m.rect.width);
  };

  it('a page created inside a Box that is already in the project keeps its own size', async () => {
    const roots = new Roots([base]);
    const first = await prepareBatch(
      roots,
      await findProject(roots, 'demo'),
      viaMarkings('pager-hug').slice(0, 3) as unknown as Operation[],
      { now: () => Date.parse(NOW) },
    );
    expect(first.result.errors).toEqual([]);
    const box = (first.result.aliases.get('$box') as { id: string }).id;
    cpSync(join(base, 'pager-hug'), join(base, 'hugbox', 'specs', 'materialized-size'), {
      recursive: true,
    });
    writeFileSync(join(base, 'hugbox', 'mapping.json'), serialize(first.result.project));
    const next = await prepareBatch(
      roots,
      await findProject(roots, 'hugbox'),
      TEXTS.map((text, i) => ({
        op: 'create_marking',
        as: `$p${i}`,
        inside: box,
        annotation: label(text),
      })) as unknown as Operation[],
      { now: () => Date.parse(NOW) },
    );
    expect(next.result.errors).toEqual([]);
    const pages = next.result.project.markings.filter((m) => m.id !== box);
    if (process.env.DUMP)
      writeFileSync(
        '/tmp/claude-0/s/582731523064/scratchpad/dump.txt',
        JSON.stringify(next.result.project.markings.map((m) => m.rect)) + '\n',
        { flag: 'a' },
      );
    expect(pages.map((m) => m.rect.width)).toEqual([60, 59, 69]);
  });

  it('create_tree and create_marking give the pages the same widths, none of 300', async () => {
    const tree = await widths(viaTree('pager-hug'));
    const marks = await widths(viaMarkings('pager-hug'));
    expect(marks.slice(-3).filter((w) => w === 300)).toEqual([]);
    expect(marks).toEqual(tree);
  });
});

describe('P3: the engine warning is listed', () => {
  it('plan_changes lists the itemSize fill inside hug warning', async () => {
    expect(has(await plan(viaTree('pager-hug')), HUG_WARNING)).toBe(true);
  });

  it('render_container lists it too', async () => {
    const result = await call('render_container', {
      project: 'demo',
      ref: '$s',
      operations: viaTree('pager-hug'),
    });
    expect(has(result, HUG_WARNING)).toBe(true);
  });
});
