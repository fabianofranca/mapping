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
import { objectSpec } from '../model/objectFixtures';

// Stage #4557, OB4 (decision 20): `find_types_by_source` and `get_component` return the inner fields of an object with
// their `sources`, at every level; the `path` of an inner field's source is relative to the object's and comes back as
// declared. Only the requested system counts in `find_types_by_source`.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let client: Client;

beforeAll(async () => {
  const base = mkdtempSync(join(tmpdir(), 'mapping-source-object-'));
  const dir = join(base, 'store');
  mkdirSync(join(dir, 'images'), { recursive: true });
  const spec = objectSpec((raw) => {
    const avatar = raw.layers[0].annotationTypes[0];
    avatar.sources = [{ system: 'figma', id: 'F-AVATAR' }];
    const variant = avatar.fields[1];
    variant.sources = [{ system: 'figma', path: 'variant' }];
    variant.fields[0].sources = [
      { system: 'figma', path: 'kind', values: { Initial: 'initial' } },
      { system: 'sketch', name: 'Other' },
    ];
    const deep = avatar.fields[4].fields[1];
    deep.fields[0].sources = [{ system: 'figma', name: 'Note' }];
    // an object with no source of its own whose inner field has one
    avatar.fields[2].fields[0].sources = [{ system: 'figma', path: 'form.id' }];
    // a column of a table that is an object, inside a row
    const list = raw.layers[0].annotationTypes[1];
    list.sources = [{ system: 'figma', id: 'F-LIST' }];
    list.fields[0].columns[1].fields[0].sources = [{ system: 'figma', path: 'amount' }];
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

async function call(name: string, args: Record<string, unknown>): Promise<Doc> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  return JSON.parse(text) as Doc;
}

describe('find_types_by_source on the inner fields of objects', () => {
  it('returns the inner fields with their sources, at every level, and the path as declared', async () => {
    const found = await call('find_types_by_source', {
      project: 'store',
      system: 'figma',
      id: 'F-AVATAR',
    });
    expect(found.total).toBe(1);
    expect(found.types[0].fields).toEqual([
      {
        key: 'variant',
        type: 'object',
        sources: [{ path: 'variant' }],
        fields: [
          {
            key: 'kind',
            type: 'enum',
            options: ['initial', 'photo', 'icon'],
            sources: [{ path: 'kind', values: { Initial: 'initial' } }],
          },
        ],
      },
      {
        key: 'form',
        type: 'object',
        fields: [{ key: 'formId', type: 'string', sources: [{ path: 'form.id' }] }],
      },
      {
        key: 'meta',
        type: 'object',
        fields: [
          {
            key: 'deep',
            type: 'object',
            fields: [{ key: 'note', type: 'string', sources: [{ name: 'Note' }] }],
          },
        ],
      },
    ]);
  });

  it('only the requested system: an inner field with just another system is left out', async () => {
    const found = await call('find_types_by_source', {
      project: 'store',
      system: 'sketch',
      name: 'Other',
    });
    // the type itself has no `sketch` source, so it is not found; the fields are searched by the type's sources only
    expect(found.total).toBe(0);
    const figma = await call('find_types_by_source', {
      project: 'store',
      system: 'figma',
      id: 'F-AVATAR',
    });
    expect(JSON.stringify(figma.types[0].fields)).not.toContain('Other');
  });

  it('an object column of a table holds its inner field with the source', async () => {
    const found = await call('find_types_by_source', {
      project: 'store',
      system: 'figma',
      id: 'F-LIST',
    });
    expect(found.types[0].fields).toEqual([
      {
        key: 'items',
        type: 'table',
        columns: [
          {
            key: 'price',
            type: 'object',
            fields: [{ key: 'amount', type: 'number', sources: [{ path: 'amount' }] }],
          },
        ],
      },
    ]);
  });
});

describe('get_component shows the sources of the inner fields', () => {
  it('nests the inner fields under the object, each with its sources as declared', async () => {
    const component = await call('get_component', {
      project: 'store',
      specId: 'objects',
      type: 'avatar',
    });
    const variant = component.fields.find((f: Doc) => f.key === 'variant');
    expect(variant.sources).toEqual([{ system: 'figma', path: 'variant' }]);
    const kind = variant.fields.find((f: Doc) => f.key === 'kind');
    expect(kind.sources).toEqual([
      { system: 'figma', path: 'kind', values: { Initial: 'initial' } },
      { system: 'sketch', name: 'Other' },
    ]);
    const meta = component.fields.find((f: Doc) => f.key === 'meta');
    const note = meta.fields.find((f: Doc) => f.key === 'deep').fields[0];
    expect(note.sources).toEqual([{ system: 'figma', name: 'Note' }]);
    // a field with no source has no `sources` key
    expect(variant.fields.find((f: Doc) => f.key === 'size')).not.toHaveProperty(
      'sources',
    );
  });
});
