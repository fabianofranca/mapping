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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runBatch } from '../../mcp/batch';
import { prepareBatch } from '../../mcp/changes';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import type { Operation } from '../../mcp/operations';
import { createServer } from '../../mcp/server';
import {
  applySpecialization,
  parseSpecText,
  serialize,
  type Project,
} from '../../src/model';
import { buildLargeProject } from '../model/largeProject';
import { GROWTH_LIMIT, GROWTH_OPTIONS } from '../support/growth';
import { expectBelow } from '../support/perfReport';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// MCP batch at scale (#882, phase 3): N `create_marking` in a container of a large project.
// Runs in `npm run test:perf`, alone and without coverage, like the other budgets. The cause that the
// tests guard against: the batch summary rebuilt the project index and sorted the short codes of
// all markings at every creation (~2.6 µs per project marking per operation: 1,000 creations
// in a project of 10,000 markings took ~26 s); now the cost per creation does not depend on the project.
const budgetIt = it.skipIf(process.env.PERF_BUDGETS === 'off');
const OPTIONS = { ...GROWTH_OPTIONS, timeout: 300_000 };
/** Absolute budgets (measured in the cloud: see the PR; ~0.3 s and ~0.5 s), with headroom for the runner. */
/**
 * Back at 1,000 ms (PC1 of stage #3697, after the stop-gap of 2,000 ms of BL3 of stage #3560): a plain creation costs
 * about 1.15× BL1's code again (batch of 1,000 in a project of 10,000 markings: median ~0.22 s against ~0.19 s on the same
 * machine; BL1's CI took 364 ms), so the cap keeps its headroom.
 */
const BUDGET_1000_MS = 1000;
const BUDGET_TOOL_1000_MS = 2000;
/**
 * `plan_changes` of 5,000 creations by `operationsFile` (AR3, decision 12): BL1's CI took 2.3 s. Back at 5,000 ms (PC1 of
 * stage #3697, after the stop-gap of 8,000 ms of BL3 of stage #3560): 1.8 s here, with the cloud's own measurement in the PR.
 */
const BUDGET_TOOL_5000_MS = 5000;
/** Stage #3560: the deferred layout against the per-operation one on 250 renames in one Box (measured in the cloud at ~15×; cap = a third). */
const RENAME_SPEEDUP_FLOOR = 5;
/**
 * Stage #3560, decision 9 (BL2): 1,000 creations `inside` 40 boxes in a project of 10,000 markings. Measured in the
 * cloud at ~13 s (BL1's code: ~175 s, 175 ms per creation); cap = 3× the measurement. The 5 s ceiling of the stage is
 * not met: what is left is the layout of the Box's tree after every creation (a creation inside a component is not
 * blind, bug #3596), which grows with the tree.
 */
const BUDGET_1000_BOXES_MS = 40_000;
/**
 * Stage #3560, decision 9 (BL2): `plan_changes` of 4,000 creations `inside` 80 boxes in a project of 2,500 markings.
 * Measured in the cloud at ~75 s; cap = 3× the measurement (the 15 s ceiling of the stage is not met, same cause as
 * above: ~50 children per Box at the end).
 */
const BUDGET_TOOL_4000_BOXES_MS = 225_000;
/**
 * Stage #3560, decision 10 (BL3): `render_container` of the same container with 1 and with 8 equal sibling containers (about
 * 200 materialized markings each). The render builds only the drawings of its container, so its time does not grow with the
 * siblings. Before the change it grew with them (see the PR for the measured ratio); the ceiling is the stage's.
 */
const RENDER_SIBLINGS_RATIO = 1.5;

/**
 * Stage #3596 (CS3), decision 8: 1,000 plain `create_marking` in a project of 10,000 materialized markings cost at most
 * this many times the same batch in a project of 10,000 observation markings (medians, interleaved). Before CS1 a plain
 * creation walked every materialized marking (about 7 ms each at 10,000).
 */
const PLAIN_MATERIALIZED_RATIO = 2;
/**
 * Stage #3596 (CS3), decision 8: `plan_changes` of 1 container, 40 Boxes and 4,000 labels `inside` them in the same
 * 10,000-materialized project (the owner's case: 206 s before the stage). The cap is 3× the measurement; the stage's
 * target is 30 s locally.
 */
const BUDGET_TOOL_4000_IN_10K_MS = 225_000;

/**
 * Stage #3883, decision 7 (LU2): `prepareBatch` of an `update_specialization` over the siblings project of 20 containers (4,000
 * markings), against `prepareBatch` of an `update_project` over the same project. The update lays out only the trees of the
 * types the new version changes; here none, so its extra cost is the package validation and the catalog, not a tree per
 * marking. Before the change it laid out every tree of the library (6.6× the plain batch, see the PR); the target is 1.5×, and
 * the budget leaves headroom for the runner.
 */
const UPDATE_VS_PLAIN_RATIO = 2.5;
/** Stage #3590, decision 14: a `create_tree` of 1,000 nodes takes at most this many times its list of `create_marking` operations. */
const TREE_VS_LIST_RATIO = 2;
/** The size of that comparison (stage #3596, CS3): the list is blind inside a slot, so 1,000 of them cost what the tree's 1,000 nodes do. */
const TREE_VS_LIST_NODES = 1000;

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

const BATCH_IO = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};

/** One Box in `I0` with `count` labels `inside` it, laid out by the per-operation mode (the tree the renames below touch). */
async function withBoxOf(loaded: LoadedProject, count: number): Promise<LoadedProject> {
  const built = await runBatch(
    loaded,
    [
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
    ] as never,
    BATCH_IO as never,
  );
  expect(built.errors).toEqual([]);
  boxId = (built.aliases.get('$box') as { id: string }).id;
  return { ...loaded, project: built.project };
}

/** The Box `withBoxOf` built (the one batch at a time). */
let boxId = '';

/** `count` renames of the labels of the Box (a blind operation: it never reads the geometry of the tree it touches). */
const renames = (project: Project, count: number) => {
  const labels = project.markings.filter((m) => m.parentId === boxId);
  return Array.from({ length: count }, (_, i) => ({
    op: 'update_marking',
    marking: labels[i % labels.length]!.id,
    name: `Label ${i}`,
  }));
};

async function renameBatchMs(
  loaded: LoadedProject,
  count: number,
  layoutEach: boolean,
): Promise<number> {
  const start = performance.now();
  const result = await runBatch(
    loaded,
    renames(loaded.project, count) as never,
    { ...BATCH_IO, ...(layoutEach ? { layoutEach: true } : {}) } as never,
  );
  const ms = performance.now() - start;
  expect(result.errors).toEqual([]);
  expect(result.steps).toHaveLength(count);
  return ms;
}

/** `count` empty Boxes of the `materialized-size` library, spread over the first containers (10 per container), laid out as the batch does. */
async function withBoxes(
  loaded: LoadedProject,
  count: number,
): Promise<{ readonly loaded: LoadedProject; readonly boxes: readonly string[] }> {
  const built = await runBatch(
    loaded,
    Array.from({ length: count }, (_, i) => ({
      op: 'create_marking',
      as: `$box${i}`,
      container: `mapping://grande/i/i${i % 10}`,
      annotation: { type: 'materialized-size/box' },
      rect: { x: 5, y: 2750 + Math.floor(i / 10) * 20, width: 120, height: 60 },
    })) as never,
    BATCH_IO as never,
  );
  expect(built.errors).toEqual([]);
  const boxes = Array.from(
    { length: count },
    (_, i) => (built.aliases.get(`$box${i}`) as { id: string }).id,
  );
  return { loaded: { ...loaded, project: built.project }, boxes };
}

/** `count` labels created `inside` the boxes, round-robin: the materialized creation the stage's budgets guard. */
const insideCreations = (boxes: readonly string[], count: number) =>
  Array.from({ length: count }, (_, i) => ({
    op: 'create_marking',
    inside: boxes[i % boxes.length]!,
    annotation: { type: 'materialized-size/label', values: { text: 'Ok' } },
  }));

async function insideBatchMs(
  loaded: LoadedProject,
  boxes: readonly string[],
  count: number,
): Promise<number> {
  const start = performance.now();
  const result = await runBatch(
    loaded,
    insideCreations(boxes, count) as never,
    BATCH_IO as never,
  );
  const ms = performance.now() - start;
  expect(result.errors).toEqual([]);
  expect(result.created.filter((c) => c.kind === 'm')).toHaveLength(count);
  return ms;
}

async function medianInsideBatchMs(
  loaded: LoadedProject,
  boxes: readonly string[],
  count: number,
): Promise<number> {
  await insideBatchMs(loaded, boxes, count); // warm-up
  const times: number[] = [];
  for (let i = 0; i < 3; i++) times.push(await insideBatchMs(loaded, boxes, count));
  return median(times);
}

/** The shape of a tree of `count` nodes in three levels: a root box, `boxes` boxes under it and the labels spread over them. */
const treeShape = (count: number) => {
  const boxes = Math.round((count - 1) / 10);
  return { boxes, labels: count - 1 - boxes };
};

interface TreeNode {
  type: string;
  as?: string;
  values?: Record<string, string>;
  children?: TreeNode[];
}

/** A tree of exactly `count` nodes (stage #3590): `materialized-size/box` root, boxes of labels (root, level 2 boxes, level 3 labels). */
function buildTree(count: number): TreeNode {
  const { boxes, labels } = treeShape(count);
  const groups: TreeNode[] = Array.from({ length: boxes }, () => ({
    type: 'materialized-size/box',
    children: [],
  }));
  for (let i = 0; i < labels; i++) {
    groups[i % boxes]!.children!.push({
      type: 'materialized-size/label',
      values: { text: 'Ok' },
    });
  }
  return { type: 'materialized-size/box', children: groups };
}

const TREE_AT = { x: 5, y: 2750 };

const treeBatch = (count: number) => [
  {
    op: 'create_tree',
    container: 'mapping://grande/i/i0',
    at: TREE_AT,
    tree: buildTree(count),
  },
];

/** The list of `create_marking` operations a tree equals (decision 9): pre-order, `inside` the parent's alias, no `rect`. */
function listBatch(count: number) {
  const { boxes, labels } = treeShape(count);
  const operations: Record<string, unknown>[] = [
    {
      op: 'create_marking',
      as: '$root',
      container: 'mapping://grande/i/i0',
      annotation: { type: 'materialized-size/box' },
      rect: { x: TREE_AT.x, y: TREE_AT.y, width: 20, height: 20 },
    },
  ];
  const perBox = Array.from({ length: boxes }, () => 0);
  for (let i = 0; i < labels; i++) perBox[i % boxes]!++;
  for (let b = 0; b < boxes; b++) {
    operations.push({
      op: 'create_marking',
      as: `$b${b}`,
      inside: '$root',
      annotation: { type: 'materialized-size/box' },
    });
    for (let l = 0; l < perBox[b]!; l++) {
      operations.push({
        op: 'create_marking',
        inside: `$b${b}`,
        annotation: { type: 'materialized-size/label', values: { text: 'Ok' } },
      });
    }
  }
  return operations;
}

async function operationsMs(
  loaded: LoadedProject,
  operations: unknown[],
  markings: number,
): Promise<number> {
  const start = performance.now();
  const result = await runBatch(loaded, operations as never, BATCH_IO as never);
  const ms = performance.now() - start;
  // A short message: a failing batch must not make the runner format a huge value.
  expect(result.errors.length, JSON.stringify(result.errors).slice(0, 300)).toBe(0);
  expect(result.created.filter((c) => c.kind === 'm')).toHaveLength(markings);
  return ms;
}

/** A folder project of `count` equal containers (a background, no file), each with `BOXES_PER_CONTAINER` Boxes of `LABELS_PER_BOX` labels. */
const BOXES_PER_CONTAINER = 20;
const LABELS_PER_BOX = 9;

async function writeSiblingsProject(root: string, count: number): Promise<string[]> {
  const parsed = parseSpecText(
    readFileSync(join(MATERIALIZED_LIBRARY, 'materialized-size.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid materialized-size');
  const base = applySpecialization(
    projectWithLayer({
      name: 'Siblings',
      now: NOW,
      firstLayer: {
        id: 'cccccccc-0000-4000-8000-000000000001',
        name: 'L',
        color: '#D32F2F',
      },
    }),
    parsed.spec,
    { packageSpecName: 'materialized-size.spec.json' },
  );
  const dir = join(root, 'siblings');
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(MATERIALIZED_LIBRARY, join(dir, 'specs', 'materialized-size'), {
    recursive: true,
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(base));
  const roots = new Roots([root]);
  const loaded = await loadProject(roots, await findProject(roots, 'siblings'));
  const operations = Array.from({ length: count }, (_, c) => [
    {
      op: 'add_container',
      as: `$c${c}`,
      width: 1200,
      height: 900,
      background: '#FFFFFF',
    },
    ...Array.from({ length: BOXES_PER_CONTAINER }, (_, b) => [
      {
        op: 'create_marking',
        as: `$b${c}_${b}`,
        container: `$c${c}`,
        annotation: { type: 'materialized-size/box' },
        rect: {
          x: 10 + (b % 5) * 220,
          y: 10 + Math.floor(b / 5) * 120,
          width: 200,
          height: 100,
        },
      },
      ...Array.from({ length: LABELS_PER_BOX }, () => ({
        op: 'create_marking',
        inside: `$b${c}_${b}`,
        annotation: { type: 'materialized-size/label', values: { text: 'Ok' } },
      })),
    ]).flat(),
  ]).flat();
  const built = await runBatch(loaded, operations as never, BATCH_IO as never);
  expect(built.errors).toEqual([]);
  writeFileSync(join(dir, 'mapping.json'), serialize(built.project));
  return Array.from(
    { length: count },
    (_, c) =>
      `mapping://siblings/i/${(built.aliases.get(`$c${c}`) as { id: string }).id}`,
  );
}

/** A copy of the library at version 2 that changes only the `fill` of `components/sized.json`, which no marking uses. */
function writeLibraryV2(root: string): string {
  const v2 = join(root, 'materialized-size-v2');
  cpSync(MATERIALIZED_LIBRARY, v2, { recursive: true });
  const specFile = join(v2, 'materialized-size.spec.json');
  const spec = JSON.parse(readFileSync(specFile, 'utf8')) as object;
  writeFileSync(specFile, JSON.stringify({ ...spec, version: 2 }));
  const sized = join(v2, 'components', 'sized.json');
  writeFileSync(sized, readFileSync(sized, 'utf8').replace('#EADDFF', '#FFDDEE'));
  return v2;
}

async function renderContainerMs(client: Client, ref: string): Promise<number> {
  const start = performance.now();
  const result = await client.callTool({
    name: 'render_container',
    arguments: { project: 'siblings', ref },
  });
  const ms = performance.now() - start;
  const text = (result.content as { text?: string }[])[0]?.text ?? '';
  expect(result.isError, text.slice(0, 300)).toBeFalsy();
  return ms;
}

describe('MCP batch at scale', () => {
  describe('materialized trees', () => {
    const roots: string[] = [];
    afterAll(() => {
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    // Stage #3560, decisions 1 and 6: the layout is paid at the batch's flushes, not after every operation. A rename
    // of a label re-lays out the whole Box (200 children) in the per-operation mode (`layoutEach`, test only: what the
    // batch did before), so 250 renames cost 250 layouts of the tree; deferred, they cost the one at the end. The
    // same batch in both modes, on the same project: the deferred one is several times faster (a machine-independent
    // ratio; measured in the cloud at ~15×, the floor is a third of it).
    budgetIt(
      '250 renames of the labels of one Box: the deferred layout is at least 5× faster than the per-operation one',
      OPTIONS,
      async () => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-boxperf-'));
        roots.push(root);
        const loaded = await withBoxOf(await loadMaterializedLarge(root, 20), 200);
        await renameBatchMs(loaded, 250, false); // warm-up
        const deferred: number[] = [];
        const each: number[] = [];
        for (let i = 0; i < 3; i++) {
          deferred.push(await renameBatchMs(loaded, 250, false));
          each.push(await renameBatchMs(loaded, 250, true));
        }
        const [d, e] = [median(deferred), median(each)];
        const speedup = e / d;
        console.info(
          `budget · 250 renames in one Box: deferred ${d.toFixed(0)} ms · per operation ${e.toFixed(0)} ms · ${speedup.toFixed(1)}× faster (floor ${RENAME_SPEEDUP_FLOOR}×)`,
        );
        expect(speedup, `deferred ${d} ms, per operation ${e} ms`).toBeGreaterThan(
          RENAME_SPEEDUP_FLOOR,
        );
      },
    );

    // Stage #3560, decisions 8 and 9: a creation `inside` a Box costs the same in a small or a large project, and the
    // batch's cost grows with the number of creations, not with the project or with the square of the tree.
    budgetIt(
      'creations inside one Box in a project of 10,000 markings: 250 → 1,000, ratio < 6×',
      OPTIONS,
      async () => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-boxgrow-'));
        roots.push(root);
        const { loaded, boxes } = await withBoxes(
          await loadMaterializedLarge(root, 400),
          1,
        );
        const small = await medianInsideBatchMs(loaded, boxes, 250);
        const large = await medianInsideBatchMs(loaded, boxes, 1000);
        const ratio = large / small;
        console.info(
          `growth · creations inside one Box: 250 ${small.toFixed(0)} ms · 1000 ${large.toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${GROWTH_LIMIT}×)`,
        );
        expect(ratio, 'ratio 1000/250').toBeLessThan(GROWTH_LIMIT);
      },
    );

    budgetIt(
      'creations inside 40 Boxes in a project of 10,000 markings: 250 → 1,000, ratio < 6×',
      OPTIONS,
      async () => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-boxgrow-'));
        roots.push(root);
        const { loaded, boxes } = await withBoxes(
          await loadMaterializedLarge(root, 400),
          40,
        );
        const small = await medianInsideBatchMs(loaded, boxes, 250);
        const large = await medianInsideBatchMs(loaded, boxes, 1000);
        const ratio = large / small;
        console.info(
          `growth · creations inside 40 Boxes: 250 ${small.toFixed(0)} ms · 1000 ${large.toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${GROWTH_LIMIT}×)`,
        );
        expect(ratio, 'ratio 1000/250').toBeLessThan(GROWTH_LIMIT);
      },
    );

    budgetIt(
      '1,000 creations inside 40 Boxes in a project of 10,000 markings under budget',
      OPTIONS,
      async () => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-boxcap-'));
        roots.push(root);
        const { loaded, boxes } = await withBoxes(
          await loadMaterializedLarge(root, 400),
          40,
        );
        const ms = await medianInsideBatchMs(loaded, boxes, 1000);
        console.info(
          `budget · 1,000 creations inside 40 Boxes: ${ms.toFixed(0)} ms (cap ${BUDGET_1000_BOXES_MS} ms)`,
        );
        expect(ms).toBeLessThan(BUDGET_1000_BOXES_MS);
      },
    );

    // Stage #3590, decision 14: a tree costs what its nodes cost, not more per node when it is larger.
    budgetIt(
      'a create_tree in a project of 10,000 markings: 250 → 1,000 nodes, ratio < 6×',
      OPTIONS,
      async () => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-treegrow-'));
        roots.push(root);
        const loaded = await loadMaterializedLarge(root, 400);
        const small = treeBatch(250);
        const large = treeBatch(1000);
        await operationsMs(loaded, small, 250); // warm-up
        await operationsMs(loaded, large, 1000);
        const smallTimes: number[] = [];
        const largeTimes: number[] = [];
        for (let i = 0; i < 3; i++) {
          smallTimes.push(await operationsMs(loaded, small, 250));
          largeTimes.push(await operationsMs(loaded, large, 1000));
        }
        const [s250, s1000] = [median(smallTimes), median(largeTimes)];
        const ratio = s1000 / s250;
        console.info(
          `growth · create_tree: 250 nodes ${s250.toFixed(0)} ms · 1000 nodes ${s1000.toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${GROWTH_LIMIT}×)`,
        );
        expect(ratio, 'ratio 1000/250').toBeLessThan(GROWTH_LIMIT);
      },
    );

    // Stage #3590, decision 14: the tree is not slower than the list of creations it replaces (it is meant to be faster).
    budgetIt(
      'a create_tree of 1,000 nodes takes at most 2× its list of 1,000 create_marking operations',
      OPTIONS,
      async () => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-treelist-'));
        roots.push(root);
        const loaded = await loadMaterializedLarge(root, 400);
        const asTree = treeBatch(TREE_VS_LIST_NODES);
        const asList = listBatch(TREE_VS_LIST_NODES);
        // The list runs once (it is the slow side, a tree is meant to be many times faster); the tree runs a few
        // times and its median is the number.
        await operationsMs(loaded, asTree, TREE_VS_LIST_NODES); // warm-up
        const treeTimes: number[] = [];
        for (let i = 0; i < 2; i++)
          treeTimes.push(await operationsMs(loaded, asTree, TREE_VS_LIST_NODES));
        const listTimes = [await operationsMs(loaded, asList, TREE_VS_LIST_NODES)];
        const [treeMs, listMs] = [median(treeTimes), median(listTimes)];
        const ratio = treeMs / listMs;
        console.info(
          `budget · ${TREE_VS_LIST_NODES} nodes: create_tree ${treeMs.toFixed(0)} ms · ${asList.length} create_marking ${listMs.toFixed(0)} ms · tree/list ${ratio.toFixed(2)}× (cap ${TREE_VS_LIST_RATIO}×)`,
        );
        expectBelow(
          ratio,
          TREE_VS_LIST_RATIO,
          'tree/list ratio (the value is a ratio, not ms)',
        );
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
    '1,000 creations in a project of 10,000 markings under budget (1 s)',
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

    budgetIt(
      '4,000 creations inside 80 Boxes by operationsFile in a project of 2,500 markings under budget',
      OPTIONS,
      async () => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-boxtool-'));
        roots.push(root);
        const { loaded, boxes } = await withBoxes(
          await loadMaterializedLarge(root, 100),
          80,
        );
        writeFileSync(join(root, 'grande', 'mapping.json'), serialize(loaded.project));
        const file = join(root, 'boxes-4000.json');
        writeFileSync(file, JSON.stringify(insideCreations(boxes, 4000)));
        const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
        await createServer({ roots: [root] }).connect(serverSide);
        client = new Client({ name: 'batch', version: '0' });
        await client.connect(clientSide);
        const start = performance.now();
        // The server gives the event loop back at its checkpoints (BL4), so the client's own request timer (60 s by
        // default in the SDK) now runs while the batch does: the call may take up to the budget.
        const result = await client.callTool(
          {
            name: 'plan_changes',
            arguments: { project: 'grande', operationsFile: file },
          },
          undefined,
          { timeout: BUDGET_TOOL_4000_BOXES_MS },
        );
        const ms = performance.now() - start;
        const text = (result.content as { text: string }[])[0]!.text;
        expect(result.isError, text.slice(0, 300)).toBeFalsy();
        expect(
          JSON.parse(text).valid,
          JSON.stringify(JSON.parse(text).errors?.slice(0, 2)),
        ).toBe(true);
        console.info(
          `budget · plan_changes of 4,000 creations inside 80 Boxes (2,500 markings): ${ms.toFixed(0)} ms (cap ${BUDGET_TOOL_4000_BOXES_MS} ms)`,
        );
        expect(ms).toBeLessThan(BUDGET_TOOL_4000_BOXES_MS);
      },
    );
  });
  // The 10,000-materialized project of the siblings fixture (50 containers of 200 materialized markings), written once.
  describe('a project of 10,000 materialized markings', () => {
    const root = mkdtempSync(join(tmpdir(), 'mapping-ten-k-'));
    let loaded: LoadedProject;
    let client: Client | undefined;
    beforeAll(async () => {
      await writeSiblingsProject(root, 50);
      const roots = new Roots([root]);
      loaded = await loadProject(roots, await findProject(roots, 'siblings'));
    }, 900_000);
    afterAll(async () => {
      await client?.close();
      rmSync(root, { recursive: true, force: true });
    });

    /**
     * `count` plain creations in a container the batch adds (empty in both projects), 8 × 8 on a 10 px pitch: the same
     * batch runs on either project, so only what the project holds differs.
     */
    const plainCreations = (count: number) => [
      { op: 'add_container', as: '$c', width: 1200, height: 900, background: '#FFFFFF' },
      ...Array.from({ length: count }, (_, i) => ({
        op: 'create_marking',
        container: '$c',
        rect: {
          x: (i % 100) * 10 + 5,
          y: 5 + Math.floor(i / 100) * 10,
          width: 8,
          height: 8,
        },
      })),
    ];

    async function plainMs(project: LoadedProject): Promise<number> {
      const start = performance.now();
      const result = await runBatch(
        project,
        plainCreations(1000) as never,
        BATCH_IO as never,
      );
      const ms = performance.now() - start;
      expect(result.errors).toEqual([]);
      expect(result.created.filter((c) => c.kind === 'm')).toHaveLength(1000);
      return ms;
    }

    budgetIt(
      '1,000 plain creations cost at most 2× the same batch in a project of 10,000 observation markings',
      OPTIONS,
      async () => {
        const observation = {
          project: buildLargeProject({ images: 400 }),
          location: { name: 'grande' },
        } as never as LoadedProject;
        await plainMs(observation); // warm-up
        await plainMs(loaded);
        const materialized: number[] = [];
        const plain: number[] = [];
        for (let i = 0; i < 3; i++) {
          plain.push(await plainMs(observation));
          materialized.push(await plainMs(loaded));
        }
        const [m, o] = [median(materialized), median(plain)];
        const ratio = m / o;
        console.info(
          `budget · 1,000 plain creations: 10,000 materialized ${m.toFixed(0)} ms · 10,000 observation ${o.toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${PLAIN_MATERIALIZED_RATIO}×)`,
        );
        expectBelow(
          ratio,
          PLAIN_MATERIALIZED_RATIO,
          'plain materialized/observation ratio (the value is a ratio, not ms)',
        );
      },
    );

    // The owner's case (#3596, owner's P3): 4,000 labels inside 40 Boxes of a project of 10,000 materialized markings.
    budgetIt(
      'plan_changes of 4,000 creations inside 40 Boxes in a project of 10,000 materialized markings under budget',
      OPTIONS,
      async () => {
        const operations = [
          {
            op: 'add_container',
            as: '$c',
            width: 1200,
            height: 900,
            background: '#FFFFFF',
          },
          ...Array.from({ length: 40 }, (_, b) => ({
            op: 'create_marking',
            as: `$b${b}`,
            container: '$c',
            annotation: { type: 'materialized-size/box' },
            rect: {
              x: 10 + (b % 8) * 130,
              y: 10 + Math.floor(b / 8) * 70,
              width: 120,
              height: 60,
            },
          })),
          ...Array.from({ length: 4000 }, (_, i) => ({
            op: 'create_marking',
            inside: `$b${i % 40}`,
            annotation: { type: 'materialized-size/label', values: { text: 'Ok' } },
          })),
        ];
        const file = join(root, 'boxes-4000-in-10k.json');
        writeFileSync(file, JSON.stringify(operations));
        const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
        await createServer({ roots: [root] }).connect(serverSide);
        client = new Client({ name: 'batch', version: '0' });
        await client.connect(clientSide);
        const start = performance.now();
        const result = await client.callTool(
          {
            name: 'plan_changes',
            arguments: { project: 'siblings', operationsFile: file },
          },
          undefined,
          { timeout: BUDGET_TOOL_4000_IN_10K_MS },
        );
        const ms = performance.now() - start;
        const text = (result.content as { text: string }[])[0]!.text;
        expect(result.isError, text.slice(0, 300)).toBeFalsy();
        expect(
          JSON.parse(text).valid,
          JSON.stringify(JSON.parse(text).errors?.slice(0, 2)),
        ).toBe(true);
        console.info(
          `budget · plan_changes of 4,000 creations inside 40 Boxes (10,000 materialized markings): ${ms.toFixed(0)} ms (cap ${BUDGET_TOOL_4000_IN_10K_MS} ms)`,
        );
        expect(ms).toBeLessThan(BUDGET_TOOL_4000_IN_10K_MS);
      },
    );
  });

  describe('render_container', () => {
    const roots: string[] = [];
    const clients: Client[] = [];
    afterAll(async () => {
      for (const c of clients) await c.close();
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    async function openProject(containers: number) {
      const root = mkdtempSync(join(tmpdir(), 'mapping-siblings-'));
      roots.push(root);
      const refs = await writeSiblingsProject(root, containers);
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await createServer({ roots: [root] }).connect(serverSide);
      const client = new Client({ name: 'render', version: '0' });
      await client.connect(clientSide);
      clients.push(client);
      return { client, ref: refs[0]! };
    }

    // Stage #3560, decision 10: the render builds the drawings of its own container only; before, it built those of every
    // container of the project and then filtered, so the time grew with the siblings.
    budgetIt(
      'the render of one container with 7 more equal containers takes at most 1.5× the render of the same container alone',
      OPTIONS,
      async () => {
        const alone = await openProject(1);
        const crowded = await openProject(8);
        // Interleaved rounds, so both see the same heap and cache state.
        await renderContainerMs(alone.client, alone.ref);
        await renderContainerMs(crowded.client, crowded.ref);
        const one: number[] = [];
        const eight: number[] = [];
        for (let i = 0; i < 9; i++) {
          one.push(await renderContainerMs(alone.client, alone.ref));
          eight.push(await renderContainerMs(crowded.client, crowded.ref));
        }
        const ratio = median(eight) / median(one);
        console.info(
          `growth · render_container: 1 container ${median(one).toFixed(0)} ms · 8 containers ${median(eight).toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${RENDER_SIBLINGS_RATIO}×)`,
        );
        expect(ratio, 'ratio 8 containers / 1').toBeLessThan(RENDER_SIBLINGS_RATIO);
      },
    );
  });

  describe('update_specialization', () => {
    const roots: string[] = [];
    afterAll(() => {
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    // Stage #3883, decision 7: an update that changes no used component lays out no tree, so it costs a small multiple of a
    // plain batch on the same project. Before the change every tree of the library was laid out again (the ratio between
    // project sizes cannot tell it apart: a linear re-layout grows like the plain batch).
    budgetIt(
      'a library update that changes no used component costs under 2.5× a plain batch on 4,000 markings',
      OPTIONS,
      async () => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-update-'));
        roots.push(root);
        await writeSiblingsProject(root, 20);
        const v2 = writeLibraryV2(root);
        const workspace = new Roots([root]);
        const location = await findProject(workspace, 'siblings');
        const batchMs = async (operations: readonly Operation[]): Promise<number> => {
          const start = performance.now();
          const prepared = await prepareBatch(workspace, location, operations, {
            now: () => Date.now(),
          });
          const ms = performance.now() - start;
          expect(prepared.result.errors).toEqual([]);
          return ms;
        };
        const plain = [{ op: 'update_project' }] as Operation[];
        const update = [{ op: 'update_specialization', file: v2 }] as Operation[];
        // 1 warm-up, then 7 interleaved rounds, so both see the same heap and cache state.
        await batchMs(plain);
        await batchMs(update);
        const plainTimes: number[] = [];
        const updateTimes: number[] = [];
        for (let i = 0; i < 7; i++) {
          plainTimes.push(await batchMs(plain));
          updateTimes.push(await batchMs(update));
        }
        const ratio = median(updateTimes) / median(plainTimes);
        console.info(
          `growth · library update vs plain batch: update ${median(updateTimes).toFixed(0)} ms · plain ${median(plainTimes).toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${UPDATE_VS_PLAIN_RATIO}×)`,
        );
        expect(ratio, 'ratio update / plain').toBeLessThan(UPDATE_VS_PLAIN_RATIO);
      },
    );
  });
});
