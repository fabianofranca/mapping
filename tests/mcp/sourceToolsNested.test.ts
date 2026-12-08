import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { applySpecialization, serialize, specFiles } from '../../src/model';
import { createServer } from '../../mcp/server';
import { emptyProject } from '../model/fixtures';
import { idGen } from '../model/specFixtures';
import { nestedSpec } from '../model/nestedFixtures';

// Stage #4119, NT5 (decision 19): `find_types_by_source` returns the nested `columns` with their `sources`, at every
// level, and leaves out the columns that carry no origin of the requested system.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let client: Client;

beforeAll(async () => {
  const base = mkdtempSync(join(tmpdir(), 'mapping-source-nested-'));
  const dir = join(base, 'store');
  mkdirSync(join(dir, 'images'), { recursive: true });
  const spec = nestedSpec((raw) => {
    const picker = raw.layers[0].annotationTypes[0];
    picker.sources = [{ system: 'figma', id: 'F-PICKER' }];
    const options = picker.fields[0].columns[1];
    options.sources = [{ system: 'figma', name: 'Options' }];
    options.columns[1].sources = [
      { system: 'figma', name: 'State', values: { On: 'available' } },
      { system: 'sketch', name: 'Other' },
    ];
    options.columns[2].columns[0].sources = [{ system: 'figma', name: 'Note' }];
  });
  const project = applySpecialization(emptyProject(), spec, { newId: idGen('LS') });
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  for (const [file, text] of specFiles(project)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

async function call(args: Record<string, unknown>): Promise<Doc> {
  const result = await client.callTool({ name: 'find_types_by_source', arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  return JSON.parse(text) as Doc;
}

describe('find_types_by_source on nested columns', () => {
  it('returns the nested columns with their sources, down to level 3', async () => {
    const found = await call({ project: 'store', system: 'figma', id: 'F-PICKER' });
    expect(found.total).toBe(1);
    expect(found.types[0].fields).toEqual([
      {
        key: 'variations',
        type: 'table',
        columns: [
          {
            key: 'options',
            type: 'table',
            sources: [{ name: 'Options' }],
            columns: [
              {
                key: 'state',
                type: 'enum',
                options: ['available', 'selected'],
                sources: [{ name: 'State', values: { On: 'available' } }],
              },
              {
                key: 'extras',
                type: 'table',
                columns: [{ key: 'note', type: 'string', sources: [{ name: 'Note' }] }],
              },
            ],
          },
        ],
      },
    ]);
  });

  it('only the requested system: a column with just another system is left out', async () => {
    const found = await call({ project: 'store', system: 'figma', id: 'F-PICKER' });
    const options = found.types[0].fields[0].columns[0];
    expect(JSON.stringify(options)).not.toContain('Other');
    expect(options.columns.map((c: Doc) => c.key)).toEqual(['state', 'extras']);
  });
});
