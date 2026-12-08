import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serialize, specFiles } from '../../src/model';
import { createServer } from '../../mcp/server';
import { nestedWorld } from '../model/nestedFixtures';
import { allIds, codeOf, PNG_1X1, uuidFor, withUuids } from './workspace';

// Nested rows in the MCP batch (stage #4119, NT4, decision 18): `plan_changes` and `propose_changes` creating the
// issue's `variations` payload, an update that keeps an `_id` at level 2, an alias of a level-3 row cited by a `ref`
// in the same batch, and the errors. The project is the `nestedWorld()` of the model tests with UUID ids.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let base: string;
let client: Client;
let uuids: Record<string, string>;

const id = (name: string): string => uuids[name] as string;
const ref = (letter: string, name: string): string =>
  `mapping://nested/${letter}/${codeOf(id(name))}`;

async function call(name: string, args: Record<string, unknown>): Promise<Doc> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  if (text.startsWith('MCP error')) throw new Error(text);
  const data = JSON.parse(text) as Doc;
  return result.isError === true ? { isError: true, ...data } : data;
}

const VARIATIONS = [
  {
    section: 'Color:',
    options: [
      { value: 'Black', state: 'selected' },
      { value: 'White', state: 'available' },
    ],
  },
  {
    section: 'Size:',
    options: [
      { value: 'S', state: 'available' },
      { value: 'M', state: 'selected' },
    ],
  },
];

/** The new marking and a `picker` annotation on it holding the issue's payload. */
const createOps = (values: unknown): unknown[] => [
  {
    op: 'create_marking',
    as: '$m',
    container: ref('i', 'I1'),
    rect: { x: 300, y: 300, width: 100, height: 100 },
  },
  { op: 'create_annotation', as: '$a', marking: '$m', type: 'nested/picker', values },
];

beforeAll(async () => {
  const project = nestedWorld();
  const all = allIds(project);
  for (const row of ['V1', 'V2', 'O1', 'O2', 'O3', 'X1']) all.add(row);
  uuids = Object.fromEntries([...all].map((x) => [x, uuidFor(x)]));
  base = mkdtempSync(join(tmpdir(), 'mapping-batch-nested-'));
  const dir = join(base, 'nested');
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(dir, 'images', 'a.png'), PNG_1X1);
  writeFileSync(
    join(dir, 'mapping.json'),
    withUuids(serialize(project), Object.keys(uuids)),
  );
  for (const [file, content] of specFiles(project)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), content);
  }
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});
afterAll(async () => {
  await client?.close();
});

describe('plan_changes and propose_changes with nested rows', () => {
  it('plans the issue payload: the nested rows are written with fresh `_id`s at every level', async () => {
    const plan = await call('plan_changes', {
      project: 'nested',
      operations: createOps({ variations: VARIATIONS }),
    });
    expect(plan.valid).toBe(true);
    expect(plan.changes.annotations.created).toBe(1);
  });

  it('proposes it, and the proposal holds the nested rows with distinct `_id`s; it revises too', async () => {
    const proposed = await call('propose_changes', {
      project: 'nested',
      title: 'Variations',
      operations: createOps({ variations: VARIATIONS }),
    });
    expect(proposed.proposed).toBe(true);
    const file = join(base, 'nested', proposed.files.proposal as string);
    const stored = readFileSync(file, 'utf8');
    const created = JSON.parse(stored).changes.find(
      (c: Doc) => c.entity === 'annotation' && c.kind === 'create',
    );
    const variations = created.to.values.variations as Doc[];
    const options = variations.flatMap((v) => v.options as Doc[]);
    expect(variations.map((v) => v.section)).toEqual(['Color:', 'Size:']);
    expect(options.map((o) => o.value)).toEqual(['Black', 'White', 'S', 'M']);
    const ids = [...variations, ...options].map((r) => r._id as string);
    expect(new Set(ids).size).toBe(6);
    // revised in place (nothing applied yet): one more nested row
    const revised = await call('revise_proposal', {
      project: 'nested',
      ref: proposed.proposal.ref,
      operations: createOps({
        variations: [...VARIATIONS, { section: 'Pack:', options: [{ value: 'x2' }] }],
      }),
    });
    expect(revised.isError).toBeUndefined();
    const again = readFileSync(file, 'utf8');
    expect(again).toContain('x2');
    expect(again).toContain('Pack:');
  });

  it('an update keeps an `_id` at level 2 and its sub-rows', async () => {
    const proposed = await call('propose_changes', {
      project: 'nested',
      title: 'Keep',
      operations: [
        {
          op: 'update_annotation',
          annotation: ref('a', 'P'),
          values: {
            variations: [
              {
                _id: id('V1'),
                section: 'Color:',
                options: [{ _id: id('O1'), value: 'Jet' }, { value: 'Red' }],
              },
            ],
          },
        },
      ],
    });
    expect(proposed.proposed).toBe(true);
    const stored = JSON.parse(
      readFileSync(join(base, 'nested', proposed.files.proposal as string), 'utf8'),
    );
    const change = stored.changes.find((c: Doc) => c.entity === 'annotation');
    const v1 = (change.to as Doc[])[0]!;
    expect(v1._id).toBe(id('V1'));
    const options = v1.options as Doc[];
    expect(options.map((o) => o.value)).toEqual(['Jet', 'Red']);
    expect(options[0]!._id).toBe(id('O1'));
    expect(options[1]!._id).not.toBe(id('O2'));
    // `extras` was not given: the row `X1` of `O1` keeps living
    expect((options[0]!.extras as Doc[]).map((x) => x._id)).toEqual([id('X1')]);
  });

  it('an alias of a level-3 row is cited by a `ref` of the same batch', async () => {
    const plan = await call('plan_changes', {
      project: 'nested',
      operations: [
        {
          op: 'update_annotation',
          annotation: ref('a', 'P'),
          values: {
            variations: [
              {
                _id: id('V1'),
                options: [{ _id: id('O1'), extras: [{ note: 'deep', _as: '$deep' }] }],
              },
            ],
          },
        },
        {
          op: 'update_annotation',
          annotation: ref('a', 'C'),
          values: {
            picks: [
              {
                inner: [
                  {
                    target: {
                      annotation: ref('a', 'P'),
                      key: 'variations',
                      row: '$deep',
                    },
                  },
                ],
              },
            ],
          },
        },
      ],
    });
    // `extras` rows are not `option` rows: the target is refused by the field's `accepts`, not as an unknown alias
    expect(JSON.stringify(plan)).not.toContain('unknown-alias');
  });

  it('refuses an unknown or repeated nested `_id` as invalid-value at the cell path', async () => {
    const unknown = await call('plan_changes', {
      project: 'nested',
      operations: [
        {
          op: 'update_annotation',
          annotation: ref('a', 'P'),
          values: { variations: [{ _id: id('V1'), options: [{ _id: id('V2') }] }] },
        },
      ],
    });
    const dump = JSON.stringify(unknown);
    expect(dump).toContain('invalid-value');
    expect(dump).toContain('variations[0].options[0]');
    const repeated = await call('plan_changes', {
      project: 'nested',
      operations: [
        {
          op: 'update_annotation',
          annotation: ref('a', 'P'),
          values: {
            variations: [
              { _id: id('V1'), options: [{ _id: id('O1') }, { _id: id('O1') }] },
            ],
          },
        },
      ],
    });
    expect(JSON.stringify(repeated)).toContain('is repeated');
  });
});
