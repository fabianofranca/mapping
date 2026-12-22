import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SCREEN,
  slotsWorkspace,
  type SlotsOptions,
  type Workspace,
} from './slotsWorkspace';

// `layout.weightFill` in `get_code_hints` (stage #5622, WF4, decision 16): present only when the marking sets it, and
// `layout.code` resolves `{weightFill}`; `select` picks it like any key.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const FILL = { weightFill: { true: '', false: ', fill = false' } };
const OPTIONS: SlotsOptions = {
  tweak: (spec: Doc) => {
    spec.formatVersion = 47;
    spec.platforms = [
      {
        id: 'compose',
        name: 'Compose',
        language: 'kotlin',
        layout: {
          row: { weight: 'Modifier.weight({weight}f{weightFill})' },
          values: { row: FILL },
        },
      },
    ];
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

const slotChildren = (doc: Doc): Doc[] =>
  (doc.tree.annotations[0].args ?? [])
    .filter((a: Doc) => a.slot !== undefined)
    .flatMap((a: Doc) => a.children);

beforeAll(async () => {
  ws = await slotsWorkspace((add) => {
    add('bar', 'bar', { name: 'bar', rect: { x: 100, y: 100, width: 360, height: 56 } });
    add('p1', 'pin', { name: 'p1', parentId: 'mk-bar', slot: 'actions' });
    add('p2', 'pin', { name: 'p2', parentId: 'mk-bar', slot: 'actions' });
    add('p3', 'pin', { name: 'p3', parentId: 'mk-bar', slot: 'actions' });
  }, OPTIONS);
  const file = join(ws.dir, 'mapping.json');
  const own: Record<string, object> = {
    'mk-p1': { weight: 1, weightFill: false },
    'mk-p2': { weight: 2 },
  };
  const patch = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(patch);
    if (typeof value !== 'object' || value === null) return;
    const node = value as Doc;
    if (typeof node.id === 'string' && own[node.id] !== undefined) {
      Object.assign(node, own[node.id]);
    }
    Object.values(node).forEach(patch);
  };
  const doc = JSON.parse(readFileSync(file, 'utf8')) as Doc;
  patch(doc);
  writeFileSync(file, JSON.stringify(doc));
});

afterAll(async () => {
  await ws.client.close();
  rmSync(ws.base, { recursive: true, force: true });
});

describe('get_code_hints layout.weightFill', () => {
  it('a child with weightFill false carries it and writes fill = false', async () => {
    const p1 = slotChildren(await hints('bar')).find((c) => c.name === 'p1')!;
    expect(p1.layout).toEqual({
      parent: 'row',
      weight: 1,
      weightFill: false,
      code: ['Modifier.weight(1f, fill = false)'],
    });
  });

  it('a child without the key has no layout.weightFill and writes the default', async () => {
    const p2 = slotChildren(await hints('bar')).find((c) => c.name === 'p2')!;
    expect(p2.layout).toEqual({
      parent: 'row',
      weight: 2,
      code: ['Modifier.weight(2f)'],
    });
    expect(p2.layout).not.toHaveProperty('weightFill');
  });

  it('a child that sets nothing carries only its parent', async () => {
    const p3 = slotChildren(await hints('bar')).find((c) => c.name === 'p3')!;
    expect(p3.layout).toEqual({ parent: 'row' });
  });

  it('select picks it like any key', async () => {
    const doc = await hints('p1', { select: { tree: { layout: true } } });
    expect(doc.tree.layout.weightFill).toBe(false);
    expect(doc.tree.layout.code).toContain('Modifier.weight(1f, fill = false)');
  });
});
