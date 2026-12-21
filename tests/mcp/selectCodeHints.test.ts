import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../../mcp/server';
import { exampleFiles } from '../../scripts/exampleProject.mjs';
import { SCREEN, slotsWorkspace, type Workspace } from './slotsWorkspace';

// Stage #5441, phase D1 (decisions 30 to 32): `get_code_hints` and `get_component` take `select`; `get_code_hints`
// builds `types` and `repos` only when selected, on a Material 3 screen of the example project.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let base = '';
let client: Client;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'select-code-hints-'));
  for (const [path, bytes] of await exampleFiles()) {
    const file = join(base, 'full-example', path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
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

async function text(name: string, args: Doc): Promise<string> {
  const result = (await client.callTool({ name, arguments: args })) as {
    content: { text: string }[];
  };
  return result.content[0]!.text;
}

const call = async (name: string, args: Doc): Promise<Doc> =>
  JSON.parse(await text(name, args)) as Doc;

/** A marking of the example project by container and name. */
async function markingRef(container: string, name: string): Promise<string> {
  const list = await call('list_markings', { project: 'full-example', container });
  const marking = (list.markings as { name: string; ref: string }[]).find(
    (m) => m.name === name,
  );
  if (marking === undefined) throw new Error(`no ${name} in ${container}`);
  return marking.ref;
}

/** The `Filters` row of the Settings container: a Material 3 screen part with several types. */
const filtersRef = (): Promise<string> => markingRef('Settings', 'Filters');

describe('get_code_hints with `select`', () => {
  it('without `select` the answer is the same as before', async () => {
    const ref = await filtersRef();
    const doc = await call('get_code_hints', { ref, platform: 'compose' });
    expect(Object.keys(doc)).toEqual(
      expect.arrayContaining([
        'marking',
        'platform',
        'repos',
        'direction',
        'types',
        'codes',
        'tree',
      ]),
    );
    expect(Object.keys(doc.types).length).toBeGreaterThan(0);
  });

  // Decision 32: the tree alone is at most 10% of the full answer. Measured on the example project (bytes, tree of
  // full): `Order details/Item 1` (list-item) 881 of 23,294 (4%), `Settings/Notifications` (switch) 523 of 37,473
  // (1%). A marking whose type has `variants` carries its blocks once in `codes` (C1, #5492: `Settings/Filters`
  // 176,870 bytes before, 99,106 after), so the tree stays the largest part there: `select` still drops `types`,
  // `codes` and `repos`, but the 10% holds only where the tree is small.
  it.each([
    ['Order details', 'Item 1'],
    ['Settings', 'Notifications'],
  ])(
    '`select: { tree: true }` on %s/%s answers only the tree, in at most 10% of the full bytes',
    async (container, name) => {
      const ref = await markingRef(container, name);
      const args = { ref, platform: 'compose' };
      const full = await text('get_code_hints', args);
      const tree = await text('get_code_hints', { ...args, select: { tree: true } });
      const doc = JSON.parse(tree) as Doc;
      // Decision 30 of #5493: a tree-only selection also brings the notices of the types in the tree.
      expect(Object.keys(doc).filter((k) => k !== 'treeNotices')).toEqual(['tree']);
      expect(doc.tree).toEqual((JSON.parse(full) as Doc).tree);
      console.info(
        `get_code_hints ${container}/${name}: full ${full.length} bytes, tree ${tree.length} bytes`,
      );
      expect(tree.length).toBeLessThanOrEqual(full.length * 0.1);
    },
  );

  it('`select: { tree: true }` leaves `types` and `repos` out of a marking with variants', async () => {
    const ref = await filtersRef();
    const args = { ref, platform: 'compose' };
    const full = await text('get_code_hints', args);
    const tree = await text('get_code_hints', { ...args, select: { tree: true } });
    expect(
      Object.keys(JSON.parse(tree) as Doc).filter((k) => k !== 'treeNotices'),
    ).toEqual(['tree']);
    expect(tree.length).toBeLessThan(full.length);
  });

  it('`types` and `repos` are selected inside with `"*"`', async () => {
    const ref = await filtersRef();
    const doc = await call('get_code_hints', {
      ref,
      platform: 'compose',
      select: { types: { '*': { symbol: true } }, repos: true },
    });
    expect(Object.keys(doc).sort()).toEqual(['repos', 'types']);
    for (const entry of Object.values(doc.types) as Doc[])
      expect(Object.keys(entry)).toEqual(['symbol']);
    expect(Object.keys(doc.repos)).toEqual(['compose']);
  });

  it('an unknown top-level key or an empty selection is `invalid-arguments` with `known`', async () => {
    const ref = await filtersRef();
    for (const select of [{ treee: true }, {}]) {
      const doc = await call('get_code_hints', { ref, platform: 'compose', select });
      expect(doc.error.code).toBe('invalid-arguments');
      expect(doc.error.known).toEqual(
        expect.arrayContaining(['marking', 'platform', 'repos', 'types', 'tree']),
      );
    }
  });
});

describe('get_component with `select`', () => {
  const component = {
    project: 'full-example',
    specId: 'material3-compose',
    type: 'chip',
  };

  it('answers only what `select` asks, and the same as today without it', async () => {
    const full = await call('get_component', component);
    expect(Object.keys(full)).toEqual(
      expect.arrayContaining(['type', 'fields', 'examples']),
    );
    const picked = await call('get_component', {
      ...component,
      select: { type: true, fields: { key: true } },
    });
    expect(Object.keys(picked)).toEqual(expect.arrayContaining(['type', 'fields']));
    expect(picked.type).toBe(full.type);
    expect(picked.doc).toBeUndefined();
    expect((picked.fields as Doc[]).map((f) => Object.keys(f))).toEqual(
      (full.fields as Doc[]).map(() => ['key']),
    );
    expect(JSON.stringify(picked).length).toBeLessThan(JSON.stringify(full).length * 0.3);
  });

  it('keeps `omitted`, which says a part is not in the answer', async () => {
    const picked = await call('get_component', {
      ...component,
      doc: false,
      select: { type: true },
    });
    expect(picked.type).toBe('chip');
    expect(picked.omitted).toBeDefined();
  });

  it('an unknown top-level key or an empty selection is `invalid-arguments` with `known`', async () => {
    for (const select of [{ nope: true }, {}]) {
      const doc = await call('get_component', { ...component, select });
      expect(doc.error.code).toBe('invalid-arguments');
      expect(doc.error.known).toEqual(expect.arrayContaining(['type', 'fields', 'doc']));
    }
  });
});

// Stage #5492, phase C2 (decisions 26 to 28): the selection under `tree` reaches every node, and `omitted` counts the
// nodes a selection left out.
describe('get_code_hints with a node selection under `tree`', () => {
  /** Every node of a tree answer: the root, its `children`, slot arguments' and expanded targets' `children`. */
  function nodes(root: Doc): Doc[] {
    const out: Doc[] = [];
    const visitAnnotation = (a: Doc): void => {
      for (const arg of (a.args ?? []) as Doc[])
        for (const c of arg.children ?? []) visit(c);
      for (const target of (a.targets ?? []) as Doc[]) {
        if (target.annotation) visitAnnotation(target.annotation);
        for (const c of target.children ?? []) visit(c);
      }
      for (const l of (a.linked ?? []) as Doc[]) visitAnnotation(l);
    };
    function visit(n: Doc): void {
      out.push(n);
      for (const a of (n.annotations ?? []) as Doc[]) visitAnnotation(a);
      for (const c of (n.children ?? []) as Doc[]) visit(c);
    }
    visit(root);
    return out;
  }

  it('`tree: true` is whole and carries no `omitted`', async () => {
    const ref = await filtersRef();
    const doc = await call('get_code_hints', {
      ref,
      platform: 'compose',
      select: { tree: true },
    });
    expect(doc.omitted).toBeUndefined();
  });

  it('a node selection applies at every level, keeps every node and counts none left out', async () => {
    const ref = await filtersRef();
    const args = { ref, platform: 'compose' };
    const full = (await call('get_code_hints', args)).tree as Doc;
    const doc = await call('get_code_hints', {
      ...args,
      select: {
        tree: {
          ref: true,
          name: true,
          annotations: { type: true, args: true, targets: true, linked: true },
        },
      },
    });
    const picked = nodes(doc.tree as Doc);
    expect(picked.length).toBe(nodes(full).length);
    for (const n of picked)
      for (const key of Object.keys(n))
        expect(['ref', 'name', 'annotations', 'children']).toContain(key);
    expect(doc.omitted).toBeUndefined();
  });

  it('other selections keep the tree as they did and carry no `omitted`', async () => {
    const ref = await filtersRef();
    const doc = await call('get_code_hints', {
      ref,
      platform: 'compose',
      select: { types: { '*': { symbol: true } } },
    });
    expect(Object.keys(doc)).toEqual(['types']);
  });
});

describe("get_code_hints: the guide's example (decision 28)", () => {
  it('returns every node of the largest Material 3 marking, with no `definition`, in a small part of the bytes', async () => {
    const ref = await filtersRef();
    const args = { ref, platform: 'compose' };
    const full = await text('get_code_hints', args);
    const example = await text('get_code_hints', {
      ...args,
      select: {
        tree: {
          ref: true,
          name: true,
          rect: true,
          direction: true,
          anchor: true,
          annotations: {
            type: true,
            label: true,
            code: true,
            args: true,
            values: true,
            linked: true,
            targets: true,
          },
        },
        codes: { '*': { symbol: true, params: true } },
      },
    });
    console.info(
      `guide example: full ${full.length} bytes, example ${example.length} bytes`,
    );
    expect(example).not.toContain('definition');
    expect(JSON.parse(example).omitted).toBeUndefined();
    expect(example.length).toBeLessThan(full.length * 0.05);
  });
});

describe('get_code_hints: the nodes a selection left out (slot children)', () => {
  let ws: Workspace;

  const callSlots = async (args: Doc): Promise<Doc> => {
    const result = await ws.client.callTool({ name: 'get_code_hints', arguments: args });
    return JSON.parse((result.content as { text: string }[])[0]!.text) as Doc;
  };

  beforeAll(async () => {
    ws = await slotsWorkspace(
      (add) => {
        add('both', 'bar', {
          name: 'both',
          rect: { x: 100, y: 100, width: 360, height: 56 },
          values: { navLabel: 'Back', actionLabel: 'More' },
        });
        add('b1', 'pin', { name: 'b1', parentId: 'mk-both', slot: 'navigationIcon' });
        add('b2', 'pin', { name: 'b2', parentId: 'mk-both', slot: 'actions' });
        add('b3', 'pin', { name: 'b3', parentId: 'mk-both', slot: 'actions' });
      },
      {
        tweak: (spec: Doc) => {
          spec.platforms = [{ id: 'compose', name: 'Compose', language: 'kotlin' }];
          const types: Doc[] = spec.layers[0].annotationTypes;
          const params = {
            title: 'title',
            navLabel: 'navLabel',
            actionLabel: 'actionLabel',
          };
          types.find((t) => t.id === 'bar')!.code = {
            compose: {
              symbol: 'demo.Bar',
              path: 'Bar.kt',
              params,
              slots: { actions: 'trailingContent' },
            },
          };
          types.find((t) => t.id === 'pin')!.code = {
            compose: { symbol: 'demo.Pin', params: { label: 'label' } },
          };
        },
      },
    );
  });

  afterAll(async () => {
    await ws.client.close();
    rmSync(ws.base, { recursive: true, force: true });
  });

  async function ref(): Promise<string> {
    const list = await callSlots2();
    return list;
  }
  async function callSlots2(): Promise<string> {
    const result = await ws.client.callTool({
      name: 'list_markings',
      arguments: { project: 'slots', container: SCREEN },
    });
    const doc = JSON.parse((result.content as { text: string }[])[0]!.text) as Doc;
    return (doc.markings as { name: string; ref: string }[]).find(
      (m) => m.name === 'both',
    )!.ref;
  }

  it('applies the selection to the slot children and keeps every one', async () => {
    const doc = await callSlots({
      ref: await ref(),
      platform: 'compose',
      select: { tree: { ref: true, annotations: { type: true, args: true } } },
    });
    const slots = (doc.tree.annotations[0].args as Doc[]).filter(
      (a) => a.slot !== undefined,
    );
    const names = slots.flatMap((a) =>
      (a.children as Doc[]).map((c) => Object.keys(c).sort()),
    );
    expect(names).toHaveLength(3);
    for (const keys of names) expect(keys).toEqual(['annotations', 'ref']);
    expect(doc.omitted).toBeUndefined();
  });

  it('a selection without `args` says how many nodes it left out', async () => {
    const doc = await callSlots({
      ref: await ref(),
      platform: 'compose',
      select: { tree: { ref: true, annotations: { type: true } } },
    });
    expect(doc.omitted).toEqual({ nodes: 3 });
    expect(doc.tree.annotations[0].args).toBeUndefined();
  });

  it('`tree: true` is whole and counts nothing', async () => {
    const doc = await callSlots({
      ref: await ref(),
      platform: 'compose',
      select: { tree: true },
    });
    expect(doc.omitted).toBeUndefined();
  });
});
