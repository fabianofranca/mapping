import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SCREEN,
  slotsWorkspace,
  type SlotsOptions,
  type Workspace,
} from './slotsWorkspace';

// A6 of #5491 (decisions 24 and 26): each node of the `get_code_hints` tree gains `layout: { parent, align?, justify?,
// weight?, span?, code? }`: the parent's slot layout type, the keys the marking sets and the lines of the platform's
// `layout` for them. A marking whose parent lays nothing out has none; `select` picks it like any key.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const OPTIONS: SlotsOptions = {
  tweak: (spec: Doc) => {
    spec.formatVersion = 46;
    spec.platforms = [
      {
        id: 'compose',
        name: 'Compose',
        language: 'kotlin',
        layout: {
          row: {
            weight: 'Modifier.weight({weight}f)',
            align: 'Modifier.align(Alignment.{align})',
          },
          none: { align: 'Modifier.align(Alignment.{place})' },
          values: {
            row: { align: { center: 'CenterVertically' } },
            none: { place: { 'center-center': 'Center' } },
          },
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
    add('p1', 'pin', { name: 'p1', parentId: 'mk-bar', slot: 'navigationIcon' });
    add('p2', 'pin', { name: 'p2', parentId: 'mk-bar', slot: 'actions' });
    add('p3', 'pin', { name: 'p3', parentId: 'mk-bar', slot: 'actions' });
  }, OPTIONS);
  // The child's own keys are stored on the markings (the placer does not take them).
  const file = join(ws.dir, 'mapping.json');
  const own: Record<string, object> = {
    'mk-p1': { align: 'center', justify: 'center' },
    'mk-p2': { weight: 2, align: 'center' },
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

describe('get_code_hints layout', () => {
  it('a `row` child with weight 2 gets Modifier.weight(2f) and its align', async () => {
    const p2 = slotChildren(await hints('bar')).find((c) => c.name === 'p2')!;
    expect(p2.layout).toEqual({
      parent: 'row',
      align: 'center',
      weight: 2,
      code: ['Modifier.weight(2f)', 'Modifier.align(Alignment.CenterVertically)'],
    });
  });

  it('a `none` child with align and justify center gets Modifier.align(Alignment.Center)', async () => {
    const p1 = slotChildren(await hints('bar')).find((c) => c.name === 'p1')!;
    expect(p1.layout).toEqual({
      parent: 'none',
      align: 'center',
      justify: 'center',
      code: ['Modifier.align(Alignment.Center)'],
    });
  });

  it('a child that sets nothing carries only its parent, with no code', async () => {
    const p3 = slotChildren(await hints('bar')).find((c) => c.name === 'p3')!;
    expect(p3.layout).toEqual({ parent: 'row' });
  });

  it('a marking with no parent has no layout', async () => {
    expect((await hints('bar')).tree.layout).toBeUndefined();
  });

  it('select picks it like any key', async () => {
    const doc = await hints('p2', { select: { tree: { layout: true } } });
    expect(doc.tree.layout.parent).toBe('row');
    expect(doc.tree.layout.code).toContain('Modifier.weight(2f)');
  });
});
