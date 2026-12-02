import {
  cpSync,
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
import { afterAll, describe, expect, it } from 'vitest';
import { runBatch } from '../../mcp/batch';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { createServer } from '../../mcp/server';
import {
  applySpecialization,
  parseSpecText,
  serialize,
  type Project,
} from '../../src/model';
import { buildLargeProject } from '../model/largeProject';
import { GROWTH_LIMIT, GROWTH_OPTIONS } from '../support/growth';
import { NOW } from '../model/fixtures';

// MCP batch at scale (#882, phase 3): N `create_marking` in a container of a large project.
// Runs in `npm run test:perf`, alone and without coverage, like the other budgets. The cause that the
// tests guard against: the batch summary rebuilt the project index and sorted the short codes of
// all markings at every creation (~2.6 µs per project marking per operation: 1,000 creations
// in a project of 10,000 markings took ~26 s); now the cost per creation does not depend on the project.
const budgetIt = it.skipIf(process.env.PERF_BUDGETS === 'off');
const OPTIONS = { ...GROWTH_OPTIONS, timeout: 120_000 };
/** Absolute budgets (measured in the cloud: see the PR; ~0.3 s and ~0.5 s), with headroom for the runner. */
const BUDGET_1000_MS = 1000;
const BUDGET_TOOL_1000_MS = 2000;
/** `plan_changes` of 5,000 creations by `operationsFile` (AR3, decision 12): measured in the cloud at ~1.7 s, cap with ~3× headroom (as the 1,000 budget). */
const BUDGET_TOOL_5000_MS = 5000;

/** The i-th new marking of `I0`: on a grid below the fixture groups. */
const newRect = (i: number) => ({
  x: (i % 190) * 21 + 5,
  y: 2750 + Math.floor(i / 190) * 22,
  width: 20,
  height: 20,
});
/** A denser grid (8 × 8 on a 10 px pitch) for batches of more than 2,000 creations: the strip below the fixture groups fits 9,750. */
const denseRect = (i: number) => ({
  x: (i % 390) * 10 + 5,
  y: 2750 + Math.floor(i / 390) * 10,
  width: 8,
  height: 8,
});
/** `count` creations in `I0`, cited by the `mapping://` reference, as the agent cites a container. */
const creations = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    op: 'create_marking',
    container: 'mapping://grande/i/i0',
    rect: count > 2000 ? denseRect(i) : newRect(i),
  }));

const median = (xs: number[]) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

async function batchMs(project: Project, count: number): Promise<number> {
  const start = performance.now();
  const result = await runBatch(
    { project, location: { name: 'grande' } } as never,
    creations(count) as never,
    {
      readSource: () => Promise.reject(new Error('no files')),
      readSpecInput: () => Promise.reject(new Error('no files')),
      takenImageFiles: new Set<string>(),
      now: () => new Date(NOW),
    } as never,
  );
  const ms = performance.now() - start;
  expect(result.errors).toEqual([]);
  expect(result.created).toHaveLength(count);
  return ms;
}

async function medianBatchMs(project: Project, count: number): Promise<number> {
  await batchMs(project, count); // warm-up
  const times: number[] = [];
  for (let i = 0; i < 5; i++) times.push(await batchMs(project, count));
  return median(times);
}

const MATERIALIZED_LIBRARY = resolve('tests/fixtures/materialized-size');

/** The large project with the `materialized-size` library applied, loaded from a folder (project, catalog and fonts), as the server reads it. */
async function loadMaterializedLarge(
  root: string,
  images: number,
): Promise<LoadedProject> {
  const parsed = parseSpecText(
    readFileSync(join(MATERIALIZED_LIBRARY, 'materialized-size.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid materialized-size');
  const project = applySpecialization(buildLargeProject({ images }), parsed.spec, {
    packageSpecName: 'materialized-size.spec.json',
  });
  const dir = join(root, 'grande');
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(MATERIALIZED_LIBRARY, join(dir, 'specs', 'materialized-size'), {
    recursive: true,
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  const roots = new Roots([root]);
  return loadProject(roots, await findProject(roots, 'grande'));
}

/** One Box in `I0` and `count` labels created `inside` it: the whole growth of the box's tree is one materialized tree. */
const boxChildren = (count: number) => [
  {
    op: 'create_marking',
    as: '$box',
    container: 'mapping://grande/i/i0',
    annotation: { type: 'materialized-size/box' },
    rect: { x: 40, y: 2750, width: 120, height: 60 },
  },
  ...Array.from({ length: count }, () => ({
    op: 'create_marking',
    inside: '$box',
    annotation: { type: 'materialized-size/label', values: { text: 'Ok' } },
  })),
];

async function boxBatchMs(loaded: LoadedProject, count: number): Promise<number> {
  const start = performance.now();
  const result = await runBatch(loaded, boxChildren(count) as never, {
    readSource: () => Promise.reject(new Error('no files')),
    readSpecInput: () => Promise.reject(new Error('no files')),
    takenImageFiles: new Set<string>(),
    now: () => new Date(NOW),
  } as never);
  const ms = performance.now() - start;
  expect(result.errors).toEqual([]);
  expect(result.created).toHaveLength(2 * (count + 1));
  return ms;
}

describe('MCP batch at scale', () => {
  describe('materialized trees', () => {
    const roots: string[] = [];
    afterAll(() => {
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    // Stage #3560, decision 8: the batch lays out the trees at its flushes, not after every operation. Per
    // operation, the layout of one Box grew with the square of its children (800 children: 45 s); now the
    // creations `inside` a Box only mark the tree as pending, and the end of the batch lays it out once.
    budgetIt(
      'creations inside one Box of a project of 10,000 markings: 250 → 1,000, ratio < 6×',
      OPTIONS,
      async () => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-boxperf-'));
        roots.push(root);
        const loaded = await loadMaterializedLarge(root, 400);
        await boxBatchMs(loaded, 250); // warm-up
        const small: number[] = [];
        const large: number[] = [];
        for (let i = 0; i < 3; i++) {
          small.push(await boxBatchMs(loaded, 250));
          large.push(await boxBatchMs(loaded, 1000));
        }
        const [s, l] = [median(small), median(large)];
        const ratio = l / s;
        console.info(
          `growth · creations inside one Box: 250 ${s.toFixed(0)} ms · 1000 ${l.toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${GROWTH_LIMIT}×)`,
        );
        expect(ratio, 'ratio 1000/250').toBeLessThan(GROWTH_LIMIT);
      },
    );
  });

  budgetIt(
    'creations in a container of a project of 10,000 markings: 250 → 1,000, ratio < 6×',
    OPTIONS,
    async () => {
      const project = buildLargeProject({ images: 400 });
      const small = await medianBatchMs(project, 250);
      const large = await medianBatchMs(project, 1000);
      const ratio = large / small;
      console.info(
        `growth · batch of creations: 250 ${small.toFixed(0)} ms · 1000 ${large.toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${GROWTH_LIMIT}×)`,
      );
      expect(ratio, 'ratio 1000/250').toBeLessThan(GROWTH_LIMIT);
    },
  );

  budgetIt(
    '1,000 creations in a project of 10,000 markings under 1 s',
    OPTIONS,
    async () => {
      const project = buildLargeProject({ images: 400 });
      const ms = await medianBatchMs(project, 1000);
      console.info(
        `budget · batch of 1,000 creations: ${ms.toFixed(0)} ms (cap ${BUDGET_1000_MS} ms)`,
      );
      expect(ms).toBeLessThan(BUDGET_1000_MS);
    },
  );

  describe('plan_changes by operationsFile', () => {
    const roots: string[] = [];
    let client: Client | undefined;
    afterAll(async () => {
      await client?.close();
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    budgetIt.each([
      [1000, BUDGET_TOOL_1000_MS],
      [5000, BUDGET_TOOL_5000_MS],
    ])(
      '%i creations in a project of 2,500 markings under budget (%i ms)',
      OPTIONS,
      async (count: number, cap: number) => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-batch-'));
        roots.push(root);
        mkdirSync(join(root, 'grande'), { recursive: true });
        writeFileSync(
          join(root, 'grande', 'mapping.json'),
          serialize(buildLargeProject({ images: 100 })),
        );
        const file = join(root, `batch-${count}.json`);
        writeFileSync(file, JSON.stringify(creations(count)));
        const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
        await createServer({ roots: [root] }).connect(serverSide);
        client = new Client({ name: 'batch', version: '0' });
        await client.connect(clientSide);
        const call = () =>
          client!.callTool({
            name: 'plan_changes',
            arguments: { project: 'grande', operationsFile: file },
          });
        await call();
        const start = performance.now();
        const result = await call();
        const ms = performance.now() - start;
        const text = (result.content as { text: string }[])[0]!.text;
        expect(result.isError, text.slice(0, 300)).toBeFalsy();
        expect(
          JSON.parse(text).valid,
          JSON.stringify(JSON.parse(text).errors?.slice(0, 2)),
        ).toBe(true);
        console.info(
          `budget · plan_changes of ${count} creations (2,500 markings): ${ms.toFixed(0)} ms (cap ${cap} ms)`,
        );
        expect(ms).toBeLessThan(cap);
      },
    );
  });
});
