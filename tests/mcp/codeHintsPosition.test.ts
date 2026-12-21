import { rmSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SCREEN,
  slotsWorkspace,
  type SlotsOptions,
  type Workspace,
} from './slotsWorkspace';

// A4 of #5491 (decisions 22 and 26): each node of the `get_code_hints` tree gains `position: { index, count, first,
// last }`, the same `$sibling.*` the drawing reads: the siblings share the parent and the slot, in array order. A marking
// with no parent has none. `select` picks it like any other key.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const OPTIONS: SlotsOptions = {
  tweak: (spec: Doc) => {
    spec.platforms = [{ id: 'compose', name: 'Compose', language: 'kotlin' }];
    const types: Doc[] = spec.layers[0].annotationTypes;
    types.find((t) => t.id === 'bar')!.code = {
      compose: { symbol: 'demo.Bar', slots: { actions: 'trailingContent' } },
    };
    types.find((t) => t.id === 'pin')!.code = {
      compose: { symbol: 'demo.Pin', params: { label: 'label' } },
    };
  },
};

let ws: Workspace;

async function call(name: string, args: Record<string, unknown>) {
  const result = await ws.client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  return JSON.parse(text) as Doc;
}

async function refByName(name: string): Promise<string> {
  const list = await call('list_markings', { project: 'slots', container: SCREEN });
  const found = (list.markings as { ref: string; name: string | null }[]).find(
    (r) => r.name === name,
  );
  if (found === undefined) throw new Error(`no marking ${name}`);
  return found.ref;
}

const hints = async (name: string, extra: Record<string, unknown> = {}): Promise<Doc> =>
  call('get_code_hints', { ref: await refByName(name), platform: 'compose', ...extra });

/** The children each slot argument of the bar holds, with their position. */
const slotChildren = (doc: Doc): Doc[] =>
  (doc.tree.annotations[0].args ?? [])
    .filter((a: Doc) => a.slot !== undefined)
    .flatMap((a: Doc) => a.children);

beforeAll(async () => {
  ws = await slotsWorkspace((add) => {
    add('bar', 'bar', {
      name: 'bar',
      rect: { x: 100, y: 100, width: 360, height: 56 },
    });
    add('p1', 'pin', { name: 'p1', parentId: 'mk-bar', slot: 'navigationIcon' });
    add('p2', 'pin', { name: 'p2', parentId: 'mk-bar', slot: 'actions' });
    add('p3', 'pin', { name: 'p3', parentId: 'mk-bar', slot: 'actions' });
    add('p4', 'pin', { name: 'p4', parentId: 'mk-bar', slot: 'actions' });
  }, OPTIONS);
});

afterAll(async () => {
  await ws.client.close();
  rmSync(ws.base, { recursive: true, force: true });
});

describe('get_code_hints position', () => {
  it('numbers the children of one slot from 0, with `last` only on the third', async () => {
    const byName = Object.fromEntries(
      slotChildren(await hints('bar')).map((c) => [c.name, c.position]),
    );
    expect(byName.p2).toEqual({ index: 0, count: 3, first: true, last: false });
    expect(byName.p3).toEqual({ index: 1, count: 3, first: false, last: false });
    expect(byName.p4).toEqual({ index: 2, count: 3, first: false, last: true });
  });

  it('counts a child of another slot of the same parent apart', async () => {
    const p1 = slotChildren(await hints('bar')).find((c) => c.name === 'p1')!;
    expect(p1.position).toEqual({ index: 0, count: 1, first: true, last: true });
  });

  it('a marking with no parent has no position', async () => {
    expect((await hints('bar')).tree.position).toBeUndefined();
  });

  it('the tree of a child carries its own place among its siblings', async () => {
    expect((await hints('p3')).tree.position).toEqual({
      index: 1,
      count: 3,
      first: false,
      last: false,
    });
  });

  it('select picks it like any key', async () => {
    const doc = await hints('p3', { select: { tree: { position: true } } });
    expect(doc.tree).toEqual({
      position: { index: 1, count: 3, first: false, last: false },
    });
  });
});
