import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../../mcp/server';
import { exampleFiles } from '../../scripts/exampleProject.mjs';

// Stage #5441, phase D2 (decisions 30 and 31): `get_container`, `get_marking`, `get_annotation`, `get_tree`,
// `list_markings` and `get_flow` take `select` through `mcp/select.ts`; without it every answer is unchanged.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let base = '';
let client: Client;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'select-reads-'));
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

const raw = async (name: string, args: Doc) =>
  (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content: { text: string }[];
  };

const call = async (name: string, args: Doc): Promise<Doc> => {
  const result = await raw(name, args);
  return JSON.parse(result.content[0]!.text) as Doc;
};

const P = { project: 'full-example' };

async function firstMarking(container: string): Promise<{ ref: string; name: string }> {
  const list = await call('list_markings', { ...P, container });
  return list.markings[0] as { ref: string; name: string };
}

async function containerRef(name: string): Promise<string> {
  const { ref } = await firstMarking(name);
  const marking = await call('get_marking', { ref });
  return (marking.path as { ref: string }[])[0]!.ref;
}

const keys = (doc: Doc): string[] => Object.keys(doc).sort();

describe('select on the other read tools', () => {
  it('get_container keeps only the selected keys', async () => {
    const ref = await containerRef('Settings');
    const full = await call('get_container', { ref });
    const doc = await call('get_container', { ref, select: { name: true, width: true } });
    expect(keys(doc)).toEqual(['name', 'width']);
    expect(doc.name).toBe(full.name);
    expect(doc.width).toBe(full.width);
  });

  it('get_container: an unknown key is invalid-arguments with `known`', async () => {
    const ref = await containerRef('Settings');
    const result = await raw('get_container', { ref, select: { nope: true } });
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]!.text) as Doc;
    expect(JSON.stringify(body)).toContain('invalid-arguments');
    expect(body.error.known).toEqual(
      expect.arrayContaining(['name', 'topLevelMarkings']),
    );
  });

  it('get_marking selects inside a list and keeps the rest out', async () => {
    const { ref } = await firstMarking('Settings');
    const full = await call('get_marking', { ref });
    const doc = await call('get_marking', {
      ref,
      select: { name: true, layers: { layer: { name: true } } },
    });
    expect(keys(doc)).toEqual(['layers', 'name']);
    expect(doc.name).toBe(full.name);
    for (const layer of doc.layers as Doc[])
      expect(Object.keys(layer)).toEqual(['layer']);
  });

  it('get_marking on an arrow takes the arrow keys', async () => {
    const result = await raw('get_marking', {
      ref: 'mapping://full-example/m/does-not-exist',
      select: { nope: true },
    });
    expect(result.isError).toBe(true);
  });

  it('get_annotation keeps only the selected keys', async () => {
    const { ref } = await firstMarking('Settings');
    const marking = await call('get_marking', { ref });
    const annotation = (marking.layers as Doc[])[0]!.annotations[0] as Doc;
    const full = await call('get_annotation', { ref: annotation.ref });
    const doc = await call('get_annotation', {
      ref: annotation.ref,
      select: { ref: true, kind: true },
    });
    expect(keys(doc)).toEqual(['kind', 'ref']);
    expect(doc.kind).toBe(full.kind);
  });

  it('get_tree keeps only the selected keys', async () => {
    const ref = await containerRef('Settings');
    const full = await call('get_tree', { ref });
    const doc = await call('get_tree', { ref, select: { container: true } });
    expect(keys(doc)).toEqual(['container']);
    expect(doc.container).toBe(full.container);
  });

  it('list_markings keeps `truncated` and `nextOffset` whatever it selects', async () => {
    const args = { ...P, limit: 1 };
    const full = await call('list_markings', args);
    expect(full.truncated).toBe(true);
    const doc = await call('list_markings', {
      ...args,
      select: { markings: { ref: true } },
    });
    expect(keys(doc)).toEqual(['markings', 'nextOffset', 'truncated']);
    expect(doc.nextOffset).toBe(full.nextOffset);
    expect(Object.keys(doc.markings[0])).toEqual(['ref']);
  });

  it('list_markings: an empty selection is invalid-arguments', async () => {
    const result = await raw('list_markings', { ...P, select: {} });
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0]!.text).error.known).toEqual(
      expect.arrayContaining(['markings', 'total', 'truncated', 'nextOffset']),
    );
  });

  it('get_flow keeps only the selected keys', async () => {
    const full = await call('get_flow', P);
    const doc = await call('get_flow', { ...P, select: { pages: { page: true } } });
    expect(keys(doc)).toEqual(['pages']);
    for (const page of doc.pages as Doc[]) expect(Object.keys(page)).toEqual(['page']);
    expect(doc.pages.length).toBe(full.pages.length);
  });

  it('without `select` every answer is unchanged', async () => {
    const { ref } = await firstMarking('Settings');
    const c = await containerRef('Settings');
    const marking = await call('get_marking', { ref });
    const annotation = (marking.layers as Doc[])[0]!.annotations[0] as Doc;
    for (const [name, args] of [
      ['get_container', { ref: c }],
      ['get_marking', { ref }],
      ['get_annotation', { ref: annotation.ref }],
      ['get_tree', { ref: c }],
      ['list_markings', { ...P, limit: 3 }],
      ['get_flow', P],
    ] as [string, Doc][]) {
      const a = (await raw(name, args)).content[0]!.text;
      const b = (await raw(name, { ...args, select: undefined })).content[0]!.text;
      expect(b, name).toBe(a);
    }
    expect(Object.keys(await call('get_marking', { ref }))).toEqual(
      expect.arrayContaining(['ref', 'name', 'path', 'layers']),
    );
  });
});
