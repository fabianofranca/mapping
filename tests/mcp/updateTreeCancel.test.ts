import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer } from '../../mcp/server';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { SCREEN_LIBRARIES } from '../support/screenLibraries';

// Stage #3609, decision 16: an `update_tree` the client cancels stops between two nodes and changes nothing: no change in
// the project, no proposal on the disk (the same generator drive as `create_tree`'s, stage #3590, decision 14). In
// process like `createTreeCancel.test.ts`: the spy on `createBatchMarking` counts the nodes created and aborts the
// request's signal after a given number of them.

const seen = vi.hoisted(() => ({
  created: 0,
  abortAfter: 0,
  abort: null as (() => void) | null,
}));

vi.mock('../../src/model/batchMarkings', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/model/batchMarkings')>();
  return {
    ...original,
    createBatchMarking: (...args: Parameters<typeof original.createBatchMarking>) => {
      seen.created++;
      const made = original.createBatchMarking(...args);
      if (seen.abort !== null && seen.created === seen.abortAfter) seen.abort();
      return made;
    },
  };
});

const UI = SCREEN_LIBRARIES.find((lib) => lib.id === 'ui')!;
const NODES = 1000;
const ABORT_AFTER = 100;

let root: string;
let client: Client;
let n = 0;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-update-cancel-'));
  const parsed = parseSpecText(readFileSync(join(resolve(UI.dir), UI.specFile), 'utf8'));
  if (!parsed.ok) throw new Error('invalid ui library');
  const project = applySpecialization(
    projectWithLayer({
      name: 'update-cancel',
      now: NOW,
      firstLayer: { id: 'L1', name: 'Layer 1', color: '#6750A4' },
    }),
    parsed.spec,
    { packageSpecName: UI.specFile },
  );
  const dir = join(root, 'update-cancel');
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(resolve(UI.dir), join(dir, 'specs', 'ui'), { recursive: true });
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [root] }).connect(serverSide);
  client = new Client({ name: 'update-cancel', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client?.close();
  rmSync(root, { recursive: true, force: true });
});

beforeEach(() => {
  seen.created = 0;
  seen.abortAfter = 0;
  seen.abort = null;
});

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A screen with an empty column, then an `update_tree` that gives the column `NODES - 2` new leaves. */
function bigUpdate(leaves: number = NODES - 2): unknown[] {
  return [
    {
      op: 'add_container',
      as: '$screen',
      name: 'Screen',
      width: 360,
      height: 800,
      background: '#FFFFFF',
    },
    {
      op: 'create_tree',
      container: '$screen',
      at: { x: 0, y: 0 },
      tree: {
        type: 'ui/screen',
        as: '$root',
        children: [{ type: 'ui/column', slot: 'content', as: '$col' }],
      },
    },
    {
      op: 'update_tree',
      marking: '$root',
      tree: {
        ref: '$root',
        type: 'ui/screen',
        children: [
          {
            ref: '$col',
            type: 'ui/column',
            slot: 'content',
            children: Array.from({ length: leaves }, (_, i) => ({
              type: 'ui/text',
              values: { text: `Line ${i}` },
            })),
          },
        ],
      },
    },
  ];
}

function file(operations: unknown[]): string {
  const path = join(root, `batch-${++n}.json`);
  writeFileSync(path, JSON.stringify(operations));
  return path;
}

const mappingJson = (): string =>
  readFileSync(join(root, 'update-cancel', 'mapping.json'), 'utf8');

async function callAborting(name: string, args: Record<string, unknown>): Promise<void> {
  const controller = new AbortController();
  seen.abortAfter = ABORT_AFTER;
  seen.abort = () => controller.abort();
  await expect(
    client.callTool({ name, arguments: args }, undefined, { signal: controller.signal }),
  ).rejects.toBeDefined();
}

describe('an update_tree cancelled while it creates its new nodes', () => {
  it(
    'plan_changes stops between two nodes, leaves the project and the disk as they were and the next call answers',
    { timeout: 30_000 },
    async () => {
      const before = mappingJson();
      await callAborting('plan_changes', {
        project: 'update-cancel',
        operationsFile: file(bigUpdate()),
      });
      await sleep(400);
      const applied = seen.created;
      await sleep(400);
      expect(seen.created).toBe(applied);
      expect(applied).toBeGreaterThanOrEqual(ABORT_AFTER);
      expect(applied).toBeLessThan(NODES);
      expect(mappingJson()).toBe(before);
      expect(existsSync(join(root, 'update-cancel', 'proposals'))).toBe(false);
      const reply = await client.callTool({ name: 'list_projects', arguments: {} });
      expect(reply.isError).toBeFalsy();
    },
  );

  it('propose_changes writes no proposal', { timeout: 30_000 }, async () => {
    const before = mappingJson();
    await callAborting('propose_changes', {
      project: 'update-cancel',
      title: 'Cancelled update',
      operationsFile: file(bigUpdate(NODES - 200)),
    });
    await sleep(400);
    expect(mappingJson()).toBe(before);
    expect(existsSync(join(root, 'update-cancel', 'proposals'))).toBe(false);
  });
});
