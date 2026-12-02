import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addContainer, serialize } from '../../src/model';
import { createServer } from '../../mcp/server';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// The drawing proof uses the catalog AFTER the batch: a component applied in the same
// plan_changes batch (apply_specialization) also warns `component-overflow`, as in two steps.

const LAYER = 'cccccccc-0000-4000-8000-000000000001';
const PHOTO = 'bbbbbbbb-0000-4000-8000-000000000001';

// Stage #3136: a materialized marking is always laid out by its `sizing`, so a rectangle given by hand no longer
// makes the chip "too small". The chip takes its size from the numeric fields `w` and `h` (in units), and `chip`
// turns the width it is given into them.
const spec = {
  format: 'mapping-spec',
  formatVersion: 15,
  id: 'lib',
  name: 'Lib',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'chip',
          name: 'Chip',
          component: 'components/chip.json',
          fields: [
            { key: 'w', type: 'number' },
            { key: 'h', type: 'number' },
          ],
        },
      ],
    },
  ],
};

const chipComponent = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'chip',
  name: 'chip',
  size: { width: 87, height: 40 },
  sizing: { width: { $field: 'w' }, height: { $field: 'h' } },
  template: {
    type: 'frame',
    name: 'chip',
    layout: { type: 'none' },
    children: [
      {
        type: 'frame',
        name: 'core',
        width: 'hug',
        height: 'hug',
        anchors: { centerX: true, centerY: true },
        layout: { type: 'row', padding: [0, 24] },
        children: [{ type: 'rect', name: 'bar', width: 39, height: 36 }],
      },
    ],
  },
};

let base: string;
let client: Client;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-overflow-batch-'));
  const dir = join(base, 'screens');
  const lib = join(base, 'library');
  mkdirSync(join(dir, 'images'), { recursive: true });
  mkdirSync(join(lib, 'components'), { recursive: true });
  writeFileSync(join(lib, 'lib.spec.json'), JSON.stringify(spec));
  writeFileSync(join(lib, 'components', 'chip.json'), JSON.stringify(chipComponent));
  writeFileSync(join(dir, 'images', 'photo.png'), Buffer.from([0]));
  let p = projectWithLayer({
    name: 'Screens',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  p = addContainer(p, { id: PHOTO, file: 'images/photo.png', width: 400, height: 300 });
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

async function plan(operations: unknown[]) {
  const result = await client.callTool({
    name: 'plan_changes',
    arguments: { project: 'screens', operations },
  });
  const text = (result.content as { text: string }[])[0]!.text;
  return JSON.parse(text) as {
    errors?: unknown;
    issues?: { new?: { issues: { code: string; node?: string }[] }[] };
  };
}

const overflowCodes = (reply: Awaited<ReturnType<typeof plan>>) =>
  (reply.issues?.new ?? []).flatMap((e) =>
    e.issues.filter((i) => i.code === 'component-overflow').map((i) => i.node),
  );

const APPLY = { op: 'apply_specialization', file: join('library') };
const SCREEN = {
  op: 'add_container',
  as: '$screen',
  width: 300,
  height: 200,
  background: '#FFEBEE',
};
const chip = (width: number) => ({
  op: 'create_marking',
  as: '$m',
  container: '$screen',
  rect: { x: 10, y: 10, width, height: 40 },
  annotation: { type: 'lib/chip', values: { w: width, h: 40 } },
});

describe('drawing proof with the library applied in the same batch', () => {
  it('apply_specialization + chip 58×40 in the same batch warns component-overflow', async () => {
    const reply = await plan([
      { ...APPLY, file: join(base, 'library') },
      SCREEN,
      chip(58),
    ]);
    expect(reply.errors).toBeUndefined();
    expect(overflowCodes(reply)).toEqual(['chip']);
  });

  it('the same batch with 87×40 does not warn', async () => {
    const reply = await plan([
      { ...APPLY, file: join(base, 'library') },
      SCREEN,
      chip(87),
    ]);
    expect(reply.errors).toBeUndefined();
    expect(overflowCodes(reply)).toEqual([]);
  });
});
