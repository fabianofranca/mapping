import { spawn } from 'node:child_process';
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
import { trackWrite, whenWritesDone, writesInProgress } from '../../mcp/proposalStore';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// Stage #3560, BL4 (decisions 11 and 12): a call the client cancels or abandons stops at its next checkpoint and the
// server answers the next calls; when stdin closes the server exits once the proposal write in progress is done.
// In process (`InMemoryTransport`, the SDK `Client`): the cancel notification reaches the server like a stdio one.

// What the spies read: the creations a batch applied, the stages a render got to, and an `abort` to call from a stage.
const seen = vi.hoisted(() => ({
  created: 0,
  painted: 0,
  encoded: 0,
  built: 0,
  abortAfterPaint: null as (() => void) | null,
  abortAfterBuild: null as (() => void) | null,
  /** `writesInProgress()` at each `updateStored` call (the proposal it marks `superseded`). */
  writingAtUpdate: [] as number[],
}));

vi.mock('../../mcp/proposalStore', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../mcp/proposalStore')>();
  return {
    ...original,
    updateStored: (...args: Parameters<typeof original.updateStored>) => {
      seen.writingAtUpdate.push(original.writesInProgress());
      return original.updateStored(...args);
    },
  };
});

vi.mock('../../src/model/batchMarkings', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/model/batchMarkings')>();
  return {
    ...original,
    createBatchMarking: (...args: Parameters<typeof original.createBatchMarking>) => {
      seen.created++;
      return original.createBatchMarking(...args);
    },
  };
});

vi.mock('../../mcp/image/containerDrawing', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../../mcp/image/containerDrawing')>();
  return {
    ...original,
    paintContainerDrawingsWithImages: async (
      ...args: Parameters<typeof original.paintContainerDrawingsWithImages>
    ) => {
      const drawn = await original.paintContainerDrawingsWithImages(...args);
      seen.painted++;
      seen.abortAfterPaint?.();
      return drawn;
    },
  };
});

vi.mock('../../mcp/image/codecs', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../mcp/image/codecs')>();
  return {
    ...original,
    encodeImage: (...args: Parameters<typeof original.encodeImage>) => {
      seen.encoded++;
      return original.encodeImage(...args);
    },
  };
});

vi.mock('../../src/model/proposalChanges', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../../src/model/proposalChanges')>();
  return {
    ...original,
    buildProposal: (...args: Parameters<typeof original.buildProposal>) => {
      const proposal = original.buildProposal(...args);
      seen.built++;
      seen.abortAfterBuild?.();
      return proposal;
    },
  };
});

const LIBRARY = resolve('tests/fixtures/materialized-size');

let root: string;
let client: Client;
let n = 0;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-cancel-'));
  const parsed = parseSpecText(
    readFileSync(join(LIBRARY, 'materialized-size.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid materialized-size');
  const project = applySpecialization(
    projectWithLayer({
      name: 'cancel',
      now: NOW,
      firstLayer: { id: 'L1', name: 'Layer 1', color: '#6750A4' },
    }),
    parsed.spec,
    { packageSpecName: 'materialized-size.spec.json' },
  );
  const dir = join(root, 'cancel');
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(LIBRARY, join(dir, 'specs', 'materialized-size'), { recursive: true });
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [root] }).connect(serverSide);
  client = new Client({ name: 'cancel', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client?.close();
  rmSync(root, { recursive: true, force: true });
});

beforeEach(() => {
  seen.created = 0;
  seen.painted = 0;
  seen.encoded = 0;
  seen.built = 0;
  seen.abortAfterPaint = null;
  seen.abortAfterBuild = null;
  seen.writingAtUpdate = [];
});

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A screen, `boxes` Boxes of the `materialized-size` library and `labels` labels created `inside` them (round-robin). */
function creations(boxes: number, labels: number): unknown[] {
  return [
    {
      op: 'add_container',
      as: '$screen',
      name: 'Screen',
      width: 2000,
      height: 2000,
      background: '#FFFFFF',
    },
    ...Array.from({ length: boxes }, (_, i) => ({
      op: 'create_marking',
      as: `$box${i}`,
      container: '$screen',
      annotation: { type: 'materialized-size/box' },
      rect: {
        x: (i % 20) * 90 + 5,
        y: Math.floor(i / 20) * 70 + 5,
        width: 80,
        height: 60,
      },
    })),
    ...Array.from({ length: labels }, (_, i) => ({
      op: 'create_marking',
      inside: `$box${i % boxes}`,
      annotation: { type: 'materialized-size/label', values: { text: 'Ok' } },
    })),
  ];
}

function file(operations: unknown[]): string {
  const path = join(root, `batch-${++n}.json`);
  writeFileSync(path, JSON.stringify(operations));
  return path;
}

interface Reply {
  readonly isError: boolean;
  readonly data: Record<string, unknown>;
  readonly image: boolean;
}

async function call(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Reply> {
  const result = await client.callTool(
    { name, arguments: args },
    undefined,
    signal === undefined ? undefined : { signal },
  );
  const content = result.content as { type: string; text?: string }[];
  const text = content.find((c) => c.type === 'text')?.text ?? '{}';
  return {
    isError: result.isError === true,
    data: JSON.parse(text) as Record<string, unknown>,
    image: content.some((c) => c.type === 'image'),
  };
}

/** The client gives up `after` ms into the call: the SDK sends `notifications/cancelled` and the promise rejects. */
async function cancelled(
  name: string,
  args: Record<string, unknown>,
  after: number,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), after);
  try {
    await expect(call(name, args, controller.signal)).rejects.toBeDefined();
  } finally {
    clearTimeout(timer);
  }
}

/** The 4,000 creations a client times out on: far more than the server can do in the time the tests give it. */
const BIG = () => file(creations(80, 4000));
const TOTAL = 80 + 4000;

describe('a cancelled call stops at its next checkpoint', () => {
  it(
    'plan_changes of 4,000 creations stops before its last operation and the next call answers at once',
    { timeout: 20_000 },
    async () => {
      await cancelled('plan_changes', { project: 'cancel', operationsFile: BIG() }, 200);
      // The work stops at the next checkpoint (about 50 ms of work), and it stays stopped.
      await sleep(400);
      const applied = seen.created;
      await sleep(400);
      expect(seen.created).toBe(applied);
      expect(applied).toBeLessThan(TOTAL);
      const started = performance.now();
      const reply = await call('list_projects', {});
      expect(performance.now() - started).toBeLessThan(1000);
      expect(reply.isError).toBe(false);
    },
  );

  it(
    'render_container of that file, cancelled, stops in the batch and draws nothing',
    { timeout: 20_000 },
    async () => {
      await cancelled(
        'render_container',
        { ref: '$screen', project: 'cancel', operationsFile: BIG() },
        200,
      );
      await sleep(400);
      const applied = seen.created;
      await sleep(400);
      expect(seen.created).toBe(applied);
      expect(applied).toBeLessThan(TOTAL);
      expect(seen.painted).toBe(0);
      expect(seen.encoded).toBe(0);
    },
  );

  it('render_container cancelled while it paints does not encode the image', async () => {
    const controller = new AbortController();
    seen.abortAfterPaint = () => controller.abort();
    const ops = file(creations(2, 4));
    await expect(
      call(
        'render_container',
        { ref: '$screen', project: 'cancel', operationsFile: ops },
        controller.signal,
      ),
    ).rejects.toBeDefined();
    await sleep(300);
    expect(seen.painted).toBe(1);
    expect(seen.encoded).toBe(0);
  });

  it('render_marking cancelled while it paints does not encode the image', async () => {
    const controller = new AbortController();
    seen.abortAfterPaint = () => controller.abort();
    const ops = file(creations(2, 0));
    await expect(
      call(
        'render_marking',
        { ref: '$box0', project: 'cancel', operationsFile: ops },
        controller.signal,
      ),
    ).rejects.toBeDefined();
    await sleep(300);
    expect(seen.painted).toBe(1);
    expect(seen.encoded).toBe(0);
  });

  it('propose_changes cancelled before the write leaves no proposals/ folder', async () => {
    const controller = new AbortController();
    seen.abortAfterBuild = () => controller.abort();
    const ops = file(creations(2, 4));
    await expect(
      call(
        'propose_changes',
        { project: 'cancel', title: 'Cancelled', operationsFile: ops },
        controller.signal,
      ),
    ).rejects.toBeDefined();
    await sleep(300);
    expect(seen.built).toBe(1);
    expect(existsSync(join(root, 'cancel', 'proposals'))).toBe(false);
  });
});

describe('a call that is not cancelled answers as before', () => {
  it('plan_changes validates the batch and counts its steps', async () => {
    const operations = creations(2, 6);
    const reply = await call('plan_changes', {
      project: 'cancel',
      operationsFile: file(operations),
    });
    expect(reply.isError).toBe(false);
    expect(reply.data.valid).toBe(true);
    expect(reply.data.operations ?? operations.length).toBe(operations.length);
  });

  it('propose_changes writes the proposal', async () => {
    const reply = await call('propose_changes', {
      project: 'cancel',
      title: 'Kept',
      operationsFile: file(creations(2, 6)),
    });
    expect(reply.isError).toBe(false);
    expect(reply.data.proposed).toBe(true);
    expect(existsSync(join(root, 'cancel', 'proposals'))).toBe(true);
  });

  it('propose_changes with supersedes marks the previous one inside the same write in progress', async () => {
    const first = await call('propose_changes', {
      project: 'cancel',
      title: 'First',
      operationsFile: file(creations(1, 1)),
    });
    const previous = (first.data.proposal as { ref: string }).ref;
    seen.writingAtUpdate = [];
    const second = await call('propose_changes', {
      project: 'cancel',
      title: 'Second',
      supersedes: previous,
      operationsFile: file(creations(2, 2)),
    });
    expect(second.data.proposed).toBe(true);
    // The server must not leave between the new proposal and the `superseded` mark: both are one write in progress.
    expect(seen.writingAtUpdate).toEqual([1]);
  });

  it('render_container draws the container', async () => {
    const reply = await call('render_container', {
      ref: '$screen',
      project: 'cancel',
      operationsFile: file(creations(2, 4)),
    });
    expect(reply.isError).toBe(false);
    expect(reply.image).toBe(true);
  });
});

describe('the proposal writes in progress', () => {
  it('are counted, and whenWritesDone waits for them', async () => {
    expect(writesInProgress()).toBe(0);
    let finish: () => void = () => undefined;
    const slow = trackWrite(() => new Promise<void>((done) => (finish = done)));
    expect(writesInProgress()).toBe(1);
    let idle = false;
    const waiting = whenWritesDone().then(() => (idle = true));
    await sleep(20);
    expect(idle).toBe(false);
    finish();
    await slow;
    await waiting;
    expect(idle).toBe(true);
    expect(writesInProgress()).toBe(0);
  });

  it('are counted down when the write fails', async () => {
    await expect(
      trackWrite(() => Promise.reject(new Error('disk full'))),
    ).rejects.toThrow('disk full');
    expect(writesInProgress()).toBe(0);
  });
});

describe('the client that disconnects (decision 12)', () => {
  it('the server exits with code 0 when stdin ends', { timeout: 20_000 }, async () => {
    const bundle = resolve('dist-mcp/mapping-mcp.js');
    const child = spawn(process.execPath, [bundle, '--root', root], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    const answered = new Promise<void>((done) => child.stdout.once('data', () => done()));
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'disconnect', version: '0' },
        },
      })}\n`,
    );
    await answered;
    const closed = new Promise<number | null>((done) =>
      child.once('exit', (code) => done(code)),
    );
    const started = performance.now();
    child.stdin.end();
    expect(await closed).toBe(0);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(stderr).toContain('mapping-mcp: client disconnected');
  });
});
