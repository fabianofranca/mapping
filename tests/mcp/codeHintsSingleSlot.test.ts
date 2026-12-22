import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  loadSpecComponents,
  parseSpecText,
  serialize,
  type NewComponentArgs,
} from '../../src/model';
import { createServer } from '../../mcp/server';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// CL1.1 (stage #5622): a child of a component with a single slot stores no `slot`, and `get_code_hints` still carries
// its `layout`. The library is a copy of `tests/fixtures/weight-fill` whose `row` has only the `content` slot.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const FIXTURE = 'tests/fixtures/weight-fill';
const SPEC_ID = 'weight-fill';
const SCREEN = 'bbbbbbbb-0000-4000-8000-000000000001';

let base: string;
let client: Client;

/** The fixture library in `dir/specs/weight-fill`, with the `badge` slot removed from `row`. */
function singleSlotLibrary(dir: string): string {
  const lib = join(dir, 'specs', SPEC_ID);
  cpSync(FIXTURE, lib, { recursive: true });
  const file = join(lib, 'components', 'row.json');
  const row = JSON.parse(readFileSync(file, 'utf8')) as Doc;
  row.template.children = row.template.children.filter((c: Doc) => c.id !== 'badge');
  writeFileSync(file, JSON.stringify(row));
  return lib;
}

function project(lib: string) {
  const specName = `${SPEC_ID}.spec.json`;
  const parsed = parseSpecText(readFileSync(join(lib, specName), 'utf8'));
  if (!parsed.ok) throw new Error(`invalid spec: ${JSON.stringify(parsed)}`);
  const loaded = loadSpecComponents(
    parsed.spec,
    `specs/${SPEC_ID}/${specName}`,
    1,
    (path) => readFileSync(join(lib, '..', '..', path), 'utf8'),
  );
  const catalog = new Map([[SPEC_ID, loaded]]);
  let p = projectWithLayer({
    name: 'Single',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'Layer 1',
      color: '#D32F2F',
    },
  });
  p = addContainer(p, { id: SCREEN, file: 'images/screen.png', width: 600, height: 400 });
  p = applySpecialization(p, parsed.spec, { packageSpecName: specName });
  const add = (id: string, typeId: string, extra: Partial<NewComponentArgs> = {}) => {
    p = addComponentMarking(
      p,
      catalog,
      {
        markingId: `mk-${id}`,
        annotationId: `an-${id}`,
        containerId: SCREEN,
        parentId: null,
        specId: SPEC_ID,
        typeId,
        ...extra,
      },
      approximateMeasurer,
    );
  };
  add('row', 'row', { name: 'row', rect: { x: 100, y: 100, width: 300, height: 56 } });
  add('child', 'text', { name: 'child', parentId: 'mk-row' });
  return {
    ...p,
    markings: p.markings.map((m) =>
      m.id === 'mk-child' ? { ...m, weight: 1, weightFill: false } : m,
    ),
  };
}

async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  return JSON.parse(text) as Doc;
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-single-slot-'));
  const dir = join(base, 'single');
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(dir, 'images', 'screen.png'), Buffer.from([0]));
  writeFileSync(join(dir, 'mapping.json'), serialize(project(singleSlotLibrary(dir))));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

describe('get_code_hints layout under a component with a single slot', () => {
  it('the child that stores no slot carries its layout and code', async () => {
    const list = await call('list_markings', { project: 'single', container: SCREEN });
    const ref = (list.markings as Doc[]).find((m) => m.name === 'row')!.ref as string;
    const doc = await call('get_code_hints', { ref, platform: 'compose' });
    const found: Doc[] = [];
    const walk = (node: Doc): void => {
      if (node.name === 'child') found.push(node);
      (node.children ?? []).forEach(walk);
      for (const a of node.annotations ?? []) {
        for (const arg of a.args ?? []) (arg.children ?? []).forEach(walk);
      }
    };
    walk(doc.tree);
    expect(found).toHaveLength(1);
    expect(found[0]!.layout).toEqual({
      parent: 'row',
      weight: 1,
      weightFill: false,
      code: ['Modifier.weight(1f, fill = false)'],
    });
  });
});
