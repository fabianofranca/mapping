import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpec,
  serialize,
  specFiles,
  type Project,
} from '../../src/model';
import { SPEC_ROWS_ICONS_FORMAT_VERSION } from '../../src/model';
import { createServer } from '../../mcp/server';
import { emptyProject } from '../model/fixtures';
import { idGen, layerOf, withRows } from '../model/specFixtures';
import { PNG_1X1, allIds, uuidFor, withUuids } from './workspace';

// Stage #5128, B2 (decision 23): `get_code_hints` returns the rows of a `table` field as the calls (or the map) that
// `code.<platform>.rows` declares, and the `code` of the type carries `rows` with each row symbol's `definition`.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC = {
  format: 'mapping-spec',
  formatVersion: SPEC_ROWS_ICONS_FORMAT_VERSION,
  id: 'tabs',
  name: 'Tabs',
  version: 1,
  platforms: [
    {
      id: 'compose',
      name: 'Compose',
      language: 'kotlin',
      repo: {
        url: 'https://github.com/org/ds',
        urlTemplate: 'https://github.com/org/ds/blob/main/{path}',
        ref: 'main',
      },
    },
  ],
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#1E88E5',
      annotationTypes: [
        {
          id: 'tabs',
          name: 'Tabs',
          fields: [
            {
              key: 'items',
              type: 'table',
              columns: [
                { key: 'title', type: 'string' },
                { key: 'icon', type: 'icon' },
              ],
            },
            {
              key: 'flags',
              type: 'table',
              columns: [
                { key: 'name', type: 'string' },
                { key: 'on', type: 'string' },
              ],
            },
          ],
          code: {
            compose: {
              symbol: 'ds.Tabs',
              path: 'ds/Tabs.kt',
              params: { items: 'items', flags: 'flags' },
              rows: {
                items: {
                  symbol: 'ds.TabMetadata',
                  path: 'ds/TabMetadata.kt',
                  params: { title: 'title', icon: 'icon' },
                  values: { icon: { add: 'IconToken.IC_ADD' } },
                },
                flags: { map: { key: 'name', value: 'on' } },
              },
            },
          },
        },
      ],
    },
  ],
};

function project(): Project {
  const parsed = parseSpec(SPEC);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: idGen('LV') });
  p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 1000 });
  p = createMarking(p, {
    id: 'MT',
    containerId: 'I1',
    rect: { x: 0, y: 0, width: 50, height: 50 },
    name: 'Tabs',
  });
  p = addTypedAnnotation(p, {
    id: 'T',
    markingId: 'MT',
    layerId: layerOf(p, 'tabs', 'ui'),
    type: { specId: 'tabs', typeId: 'tabs' },
  });
  p = withRows(p, 'T', 'items', [
    { _id: 'r1', title: 'Home', icon: 'add' },
    { _id: 'r2', title: 'Search', icon: 'close' },
  ]);
  return withRows(p, 'T', 'flags', [
    { _id: 'f1', name: 'dark', on: 'true' },
    { _id: 'f2', name: '', on: 'false' },
  ]);
}

let base: string;
let client: Client;

async function call(name: string, args: Record<string, unknown>): Promise<Doc> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  return JSON.parse(text) as Doc;
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-code-rows-'));
  const dir = join(base, 'rows');
  mkdirSync(join(dir, 'images'), { recursive: true });
  mkdirSync(join(dir, 'specs'), { recursive: true });
  writeFileSync(join(dir, 'images', 'a.png'), PNG_1X1);
  const source = project();
  const ids = [...allIds(source)];
  writeFileSync(join(dir, 'mapping.json'), withUuids(serialize(source), ids));
  for (const [file, text] of specFiles(source)) writeFileSync(join(dir, file), text);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

async function hints(): Promise<Doc> {
  const list = await call('list_markings', { project: 'rows', container: uuidFor('I1') });
  const ref = (list.markings as { ref: string }[])[0]!.ref;
  return call('get_code_hints', { ref, platform: 'compose' });
}

describe('get_code_hints with `code.rows`', () => {
  it('the table argument is the list of calls, one per row, with the columns translated', async () => {
    const doc = await hints();
    const args = doc.tree.annotations[0].args as { field: string; value: unknown }[];
    expect(args.find((a) => a.field === 'items')?.value).toEqual([
      {
        call: 'ds.TabMetadata',
        args: [
          { key: 'title', name: 'title', value: 'Home' },
          { key: 'icon', name: 'icon', value: 'IconToken.IC_ADD' },
        ],
      },
      {
        call: 'ds.TabMetadata',
        args: [
          { key: 'title', name: 'title', value: 'Search' },
          { key: 'icon', name: 'icon', value: 'close' },
        ],
      },
    ]);
  });

  it('a `map` table is an object by the key cell, a row with an empty key left out', async () => {
    const doc = await hints();
    const args = doc.tree.annotations[0].args as { field: string; value: unknown }[];
    expect(args.find((a) => a.field === 'flags')?.value).toEqual({ dark: 'true' });
  });

  it('the `code` of the type carries `rows`, with the row symbol resolved to its `definition`', async () => {
    const doc = await hints();
    const code = doc.types['tabs/tabs'];
    expect(code.symbol).toBe('ds.Tabs');
    expect(code.rows.items).toMatchObject({
      symbol: 'ds.TabMetadata',
      params: { title: 'title', icon: 'icon' },
      values: { icon: { add: 'IconToken.IC_ADD' } },
      definition: {
        path: 'ds/TabMetadata.kt',
        url: expect.stringContaining('ds/TabMetadata.kt'),
      },
    });
    expect(code.rows.items).not.toHaveProperty('path');
    expect(code.rows.flags).toEqual({ map: { key: 'name', value: 'on' } });
  });
});
