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
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runBatch } from '../../mcp/batch';
import { batchReport, prepareBatch } from '../../mcp/changes';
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
/** Stage #4074 (MP2), decision 13: 3× the phase's measurement of a warm `list_projects` on 10,000 markings (~60 ms; see the test). */
const WARM_LIST_PROJECTS_MS = 180;
const BUDGET_TOOL_1000_MS = 2000;
/**
 * `plan_changes` of 5,000 creations by `operationsFile` (AR3, decision 12): BL1's CI took 2.3 s. Back at 5,000 ms (PC1 of
 * stage #3697, after the stop-gap of 8,000 ms of BL3 of stage #3560): 1.8 s here, with the cloud's own measurement in the PR.
 */
const BUDGET_TOOL_5000_MS = 5000;
/** Stage #3560: the deferred layout against the per-operation one on 250 renames in one Box (measured in the cloud at ~15×; cap = a third). */
const RENAME_SPEEDUP_FLOOR = 5;
/**
 * Stage #3560, decision 9 (BL2), back at its target by stage #3596 (CS3): 1,000 creations `inside` 40 boxes in a project of
 * 10,000 markings. A creation inside a slot is blind and reads its slot's siblings once, so it costs what a plain one
 * costs plus its own placement: ~6.3 s measured locally (~13 s on BL2's code in the cloud); cap = 3× the measurement.
 */
const BUDGET_1000_BOXES_MS = 20_000;
/**
 * Stage #4157 (CM2), decision 7: 1,000 creations `inside` 40 Boxes of the siblings project (10,000 materialized markings).
 * A materialized creation derives the stored structure from the previous version, across the grown materialized set,
 * instead of building it over every materialized marking. Measured on one machine: 24,688 ms on the epic before CM2 (the
 * structure was built in full, a third of the time), 8,544 ms after (median of 3 batches, after a warm-up). Three times
 * the measurement is 25.6 s, above the time before the change, which would let the case pass without the derivation; the
 * cap is 20 s, which fails before the change and leaves 2.3× for a slower runner. The model tests of
 * `tests/model/settleStructureDerive.test.ts` check that the structure is derived, and not only fast.
 */
const BUDGET_1000_BOXES_10K_MS = 20_000;
/**
 * Stage #4508 (SC6), decision 16: 2,000 creations inside 20 Boxes that the same batch creates in a new container of the
 * project of 10,000 materialized markings (R75.13's shape at half size). Measured on one machine (median of 3 batches after a warm-up): 11,761 ms on `main` before the stage, 7,278 ms on
 * the epic after SC1 to SC5. The cap is 10 s: below `main`'s measurement, so the case fails there, and within 3× the epic's.
 */
const BUDGET_2000_NEW_BOXES_10K_MS = 10_000;
/**
 * Stage #3560, decision 9 (BL2), back at its target by stage #3596 (CS3): `plan_changes` of 4,000 creations `inside` 80
 * boxes in a project of 2,500 markings, ~27 s measured locally (~75 s on BL2's code in the cloud); cap = 3× the measurement.
 */
const BUDGET_TOOL_4000_BOXES_MS = 80_000;
/**
 * Stage #3560, decision 10 (BL3): `render_container` of the same container with 1 and with 8 equal sibling containers (about
 * 200 materialized markings each). The render builds only the drawings of its container, so its time does not grow with the
 * siblings. Before the change it grew with them (see the PR for the measured ratio); the ceiling is the stage's.
 */
const RENDER_SIBLINGS_RATIO = 1.5;
/**
 * Stage #5513 (MI5): `render_container` of a mirror (the original's drawings plus its own marking) costs at most this many
 * times `render_container` of its original (medians, interleaved).
 */
const RENDER_MIRROR_RATIO = 1.3;

/**
 * Stage #3596 (CS3), decision 8: 1,000 plain `create_marking` in a project of 10,000 materialized markings cost at most
 * this many times the same batch in a project of 10,000 observation markings (medians, interleaved). Before CS1 a plain
 * creation walked every materialized marking (about 7 ms each at 10,000).
 */
const PLAIN_MATERIALIZED_RATIO = 2;
/**
 * Stage #3883, decision 7 (LU2): `prepareBatch` of an `update_specialization` over the siblings project of 20 containers (4,000
 * markings), against `prepareBatch` of an `update_project` over the same project. The update lays out only the trees of the
 * types the new version changes; here none, so its extra cost is the package validation and the catalog, not a tree per
 * marking. Before the change it laid out every tree of the library (6.6× the plain batch, see the PR).
 * Stage #4157, decision 18 (#3968): the real guard is the structural assertion that no tree was laid out; this ratio stays
 * only as a loose guard at 4× (6.6× before the fix still fails it), so the runner's noise cannot turn it red. R75.8 keeps 1.6×.
 */
const UPDATE_VS_PLAIN_RATIO = 4;
/** Stage #3590, decision 14: a `create_tree` of 1,000 nodes takes at most this many times its list of `create_marking` operations. */
const TREE_VS_LIST_RATIO = 2;
/** The size of that comparison (stage #3596, CS3): the list is blind inside a slot, so 1,000 of them cost what the tree's 1,000 nodes do. */
const TREE_VS_LIST_NODES = 1000;

/**
 * Stage #4074 (MP4), decision 20: the second `prepareBatch` with `apply_specialization` of the same unchanged package takes at
 * most this share of the first (medians of 3 rounds, each on a fresh copy of the folder). The first reads and validates the
 * package; the second only walks it. See the PR for the measurement.
 */
const REPEAT_PACKAGE_RATIO = 0.3;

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
    container: 'mapping://big/i/i0',
    rect: count > 2000 ? denseRect(i) : newRect(i),
  }));

const median = (xs: number[]) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

async function batchMs(project: Project, count: number): Promise<number> {
  const start = performance.now();
  const result = await runBatch(
    { project, location: { name: 'big' } } as never,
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
  const dir = join(root, 'big');
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(MATERIALIZED_LIBRARY, join(dir, 'specs', 'materialized-size'), {
    recursive: true,
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  const roots = new Roots([root]);
  return loadProject(roots, await findProject(roots, 'big'));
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
        container: 'mapping://big/i/i0',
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
      container: `mapping://big/i/i${i % 10}`,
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
    container: 'mapping://big/i/i0',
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
      container: 'mapping://big/i/i0',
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

/** A folder project `name` in `root` with the `materialized-size` library applied and nothing else, loaded as the server reads it. */
async function writeLibraryProject(root: string, name: string): Promise<LoadedProject> {
  const parsed = parseSpecText(
    readFileSync(join(MATERIALIZED_LIBRARY, 'materialized-size.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid materialized-size');
  const base = applySpecialization(
    projectWithLayer({
      name,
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
  const dir = join(root, name);
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(MATERIALIZED_LIBRARY, join(dir, 'specs', 'materialized-size'), {
    recursive: true,
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(base));
  const roots = new Roots([root]);
  return loadProject(roots, await findProject(roots, name));
}

async function writeSiblingsProject(
  root: string,
  count: number,
  mirrors: readonly Record<string, unknown>[] = [],
): Promise<string[]> {
  const loaded = await writeLibraryProject(root, 'siblings');
  const dir = join(root, 'siblings');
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
  const built = await runBatch(
    loaded,
    [...operations, ...mirrors] as never,
    BATCH_IO as never,
  );
  expect(built.errors).toEqual([]);
  writeFileSync(join(dir, 'mapping.json'), serialize(built.project));
  const ref = (alias: string) =>
    `mapping://siblings/i/${(built.aliases.get(alias) as { id: string }).id}`;
  return [
    ...Array.from({ length: count }, (_, c) => ref(`$c${c}`)),
    ...mirrors.flatMap((m) => (typeof m.as === 'string' ? [ref(m.as)] : [])),
  ];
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
        mkdirSync(join(root, 'big'), { recursive: true });
        writeFileSync(
          join(root, 'big', 'mapping.json'),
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
            arguments: { project: 'big', operationsFile: file },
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
        writeFileSync(join(root, 'big', 'mapping.json'), serialize(loaded.project));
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
            arguments: { project: 'big', operationsFile: file },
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
  describe.skipIf(process.env.PERF_BUDGETS === 'off')(
    'a project of 10,000 materialized markings',
    () => {
      let root = '';
      let loaded: LoadedProject;
      beforeAll(async () => {
        root = mkdtempSync(join(tmpdir(), 'mapping-ten-k-'));
        await writeSiblingsProject(root, 50);
        const roots = new Roots([root]);
        loaded = await loadProject(roots, await findProject(roots, 'siblings'));
      }, 900_000);
      afterAll(async () => {
        if (root !== '') rmSync(root, { recursive: true, force: true });
      });

      /**
       * `count` plain creations in a container the batch adds (empty in both projects), 8 × 8 on a 10 px pitch: the same
       * batch runs on either project, so only what the project holds differs.
       */
      const plainCreations = (count: number) => [
        {
          op: 'add_container',
          as: '$c',
          width: 1200,
          height: 900,
          background: '#FFFFFF',
        },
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

      async function plainMs(project: LoadedProject, count = 1000): Promise<number> {
        const start = performance.now();
        const result = await runBatch(
          project,
          plainCreations(count) as never,
          BATCH_IO as never,
        );
        const ms = performance.now() - start;
        expect(result.errors).toEqual([]);
        expect(result.created.filter((c) => c.kind === 'm')).toHaveLength(count);
        return ms;
      }

      // Stage #4157 (CM2), decision 7: 1,000 labels created `inside` 40 Boxes of this project cost what a creation costs
      // with a stored structure derived from the previous version, not built over the 10,000 materialized markings.
      budgetIt(
        '1,000 creations inside 40 Boxes of a project of 10,000 materialized markings under budget',
        OPTIONS,
        async () => {
          const boxes = loaded.project.annotations
            .filter((a) => a.type?.typeId === 'box')
            .slice(0, 40)
            .map((a) => a.markingId);
          expect(boxes).toHaveLength(40);
          const ms = await medianInsideBatchMs(loaded, boxes, 1000);
          console.info(
            `budget · 1,000 creations inside 40 Boxes of 10,000 materialized markings: ${ms.toFixed(0)} ms (cap ${BUDGET_1000_BOXES_10K_MS} ms)`,
          );
          expect(ms).toBeLessThan(BUDGET_1000_BOXES_10K_MS);
        },
      );

      // Stage #4508 (SC6), decision 16: the named parent skips the geometric creation parent, the batch settles once and the
      // placement and the materialized set do not copy the project per creation.
      budgetIt(
        '2,000 creations inside 20 new Boxes of a project of 10,000 materialized markings under budget',
        OPTIONS,
        async () => {
          const operations = () => [
            {
              op: 'add_container',
              name: 'A',
              width: 6000,
              height: 2400,
              background: '#FFFFFF',
              as: '$A',
            },
            ...Array.from({ length: 20 }, (_, i) => ({
              op: 'create_marking',
              container: '$A',
              rect: { x: 10, y: 10 + 100 * i, width: 300, height: 80 },
              annotation: { type: 'materialized-size/box' },
              as: `$b${i}`,
            })),
            ...Array.from({ length: 2000 }, (_, i) => ({
              op: 'create_marking',
              inside: `$b${i % 20}`,
              annotation: {
                type: 'materialized-size/label',
                values: { text: `L${i}` },
              },
            })),
          ];
          const run = async () => {
            const start = performance.now();
            const result = await runBatch(
              loaded,
              operations() as never,
              BATCH_IO as never,
            );
            const ms = performance.now() - start;
            expect(result.errors).toEqual([]);
            expect(result.created.filter((c) => c.kind === 'm')).toHaveLength(2020);
            return ms;
          };
          await run(); // warm-up
          const times: number[] = [];
          for (let i = 0; i < 3; i++) times.push(await run());
          const ms = median(times);
          console.info(
            `budget · 2,000 creations inside 20 new Boxes of 10,000 materialized markings: ${ms.toFixed(0)} ms (cap ${BUDGET_2000_NEW_BOXES_10K_MS} ms)`,
          );
          expect(ms).toBeLessThan(BUDGET_2000_NEW_BOXES_10K_MS);
        },
      );

      budgetIt(
        '1,000 plain creations cost at most 2× the same batch in a project of 10,000 observation markings',
        OPTIONS,
        async () => {
          const observation = {
            project: buildLargeProject({ images: 400 }),
            location: { name: 'big' },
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

      // Stage #4157 (CM3), decisions 9 to 11: `idInUse` reads a map of ids and the settle scan looks up the materialized set
      // only for what passes the geometry, so the R75.11 batch (3,999 creations and the container) does not grow with the
      // materialized markings.
      budgetIt(
        '3,999 plain creations cost at most 2× the same batch in a project of 10,000 observation markings',
        OPTIONS,
        async () => {
          const observation = {
            project: buildLargeProject({ images: 400 }),
            location: { name: 'big' },
          } as never as LoadedProject;
          await plainMs(observation, 3999); // warm-up
          await plainMs(loaded, 3999);
          const materialized: number[] = [];
          const plain: number[] = [];
          for (let i = 0; i < 3; i++) {
            plain.push(await plainMs(observation, 3999));
            materialized.push(await plainMs(loaded, 3999));
          }
          const [m, o] = [median(materialized), median(plain)];
          const ratio = m / o;
          console.info(
            `budget · 3,999 plain creations: 10,000 materialized ${m.toFixed(0)} ms · 10,000 observation ${o.toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${PLAIN_MATERIALIZED_RATIO}×)`,
          );
          expectBelow(
            ratio,
            PLAIN_MATERIALIZED_RATIO,
            'plain materialized/observation ratio at 3,999 (the value is a ratio, not ms)',
          );
        },
      );
    },
  );

  describe('render_container of a mirror', () => {
    const roots: string[] = [];
    const clients: Client[] = [];
    afterAll(async () => {
      for (const c of clients) await c.close();
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    budgetIt('costs at most 1.3× the render of its original', OPTIONS, async () => {
      const root = mkdtempSync(join(tmpdir(), 'mapping-mirror-render-'));
      roots.push(root);
      const [original, mirror] = await writeSiblingsProject(root, 1, [
        { op: 'add_container', as: '$m', mirrorOf: '$c0' },
        {
          op: 'create_marking',
          container: '$m',
          annotation: { type: 'materialized-size/box' },
          rect: { x: 500, y: 700, width: 200, height: 100 },
        },
      ]);
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await createServer({ roots: [root] }).connect(serverSide);
      const client = new Client({ name: 'mirror', version: '0' });
      await client.connect(clientSide);
      clients.push(client);
      await renderContainerMs(client, original!);
      await renderContainerMs(client, mirror!);
      const base: number[] = [];
      const state: number[] = [];
      for (let i = 0; i < 9; i++) {
        base.push(await renderContainerMs(client, original!));
        state.push(await renderContainerMs(client, mirror!));
      }
      const ratio = median(state) / median(base);
      console.info(
        `growth · render_container of a mirror: original ${median(base).toFixed(0)} ms · mirror ${median(state).toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${RENDER_MIRROR_RATIO}×)`,
      );
      expect(ratio, 'ratio mirror / original').toBeLessThanOrEqual(RENDER_MIRROR_RATIO);
    });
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

  describe('the design audit in the plan', () => {
    const roots: string[] = [];
    const clients: Client[] = [];
    afterAll(async () => {
      for (const c of clients) await c.close();
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    /** Stage #3587, decision 24 (DA6): `audit_container` on a container of 1,000 instances (a cold audit with its drawings, measured in the cloud at ~85 ms; cap = 3×, see the PR). */
    const AUDIT_1000_MS = 260;
    const FILL_COLUMNS = 30;

    /** A project with the library applied and one empty container, served over an in-memory server: its container reference, the folder and the client. */
    async function openFill(): Promise<{ client: Client; ref: string; root: string }> {
      const root = mkdtempSync(join(tmpdir(), 'mapping-fill-'));
      roots.push(root);
      const loaded = await writeLibraryProject(root, 'fill');
      const built = await runBatch(
        loaded,
        [
          {
            op: 'add_container',
            as: '$fill',
            name: 'Fill',
            width: 1200,
            height: 1500,
            background: '#FFFFFF',
          },
        ] as never,
        BATCH_IO as never,
      );
      expect(built.errors).toEqual([]);
      writeFileSync(join(root, 'fill', 'mapping.json'), serialize(built.project));
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await createServer({ roots: [root] }).connect(serverSide);
      const client = new Client({ name: 'fill', version: '0' });
      await client.connect(clientSide);
      clients.push(client);
      const id = (built.aliases.get('$fill') as { id: string }).id;
      return { client, ref: `mapping://fill/i/${id}`, root };
    }

    /** `count` labels in a grid of one container: one sibling set of `count` instances (no parent, no slot). */
    const fillOperations = (ref: string, count: number) =>
      Array.from({ length: count }, (_, i) => ({
        op: 'create_marking',
        container: ref,
        annotation: { type: 'materialized-size/label', values: { text: 'Ok' } },
        rect: {
          x: (i % FILL_COLUMNS) * 40 + 8,
          y: Math.floor(i / FILL_COLUMNS) * 40 + 8,
          width: 24,
          height: 24,
        },
      }));

    // Stage #3587, decision 24 (DA6): the plan of a batch that fills one container with 250 and with 1,000 instances. The
    // plan has two parts: applying the batch (`prepareBatch`, before this stage: 1,000 flat creations cost ~10× the 250,
    // the layout of the container's growing sibling set, the same cause as #3596) and the report after it (`batchReport`:
    // both audits, the drawing proof and the design audit). The stage's ratio guards what DA6 adds, so it is measured on
    // the report; the whole plan is logged for the record and is not asserted (the batch is not DA6's).
    const reportMs = async (
      workspace: Roots,
      location: Awaited<ReturnType<typeof findProject>>,
      file: string,
    ): Promise<{ batch: number; report: number }> => {
      const operations = JSON.parse(readFileSync(file, 'utf8')) as Operation[];
      const t0 = performance.now();
      const prepared = await prepareBatch(workspace, location, operations, {
        now: () => Date.now(),
      });
      const t1 = performance.now();
      expect(prepared.result.errors).toEqual([]);
      const report = await batchReport(prepared);
      const t2 = performance.now();
      expect(report.valid).toBe(true);
      return { batch: t1 - t0, report: t2 - t1 };
    };

    budgetIt(
      'the report of a batch that fills one container grows less than 6× from 250 to 1,000 instances',
      OPTIONS,
      async () => {
        const { ref, root } = await openFill();
        const workspace = new Roots([root]);
        const location = await findProject(workspace, 'fill');
        const files = [250, 1000].map((count) => {
          const file = join(root, `fill-${count}.json`);
          writeFileSync(file, JSON.stringify(fillOperations(ref, count)));
          return file;
        });
        await reportMs(workspace, location, files[0]!);
        await reportMs(workspace, location, files[1]!);
        // Interleaved rounds, so both sizes see the same heap and cache state.
        const smallBatch: number[] = [];
        const largeBatch: number[] = [];
        const small: number[] = [];
        const large: number[] = [];
        for (let i = 0; i < 5; i++) {
          const a = await reportMs(workspace, location, files[0]!);
          const b = await reportMs(workspace, location, files[1]!);
          smallBatch.push(a.batch);
          small.push(a.report);
          largeBatch.push(b.batch);
          large.push(b.report);
        }
        const ratio = median(large) / median(small);
        console.info(
          `growth · plan_changes filling one container, the batch alone (not asserted): 250 instances ${median(smallBatch).toFixed(0)} ms · 1,000 instances ${median(largeBatch).toFixed(0)} ms · ratio ${(median(largeBatch) / median(smallBatch)).toFixed(2)}×`,
        );
        console.info(
          `growth · plan_changes filling one container, the report: 250 instances ${median(small).toFixed(0)} ms · 1,000 instances ${median(large).toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${GROWTH_LIMIT}×)`,
        );
        expect(ratio, 'ratio 1,000 / 250 instances').toBeLessThan(GROWTH_LIMIT);
      },
    );

    // The same batch, applied: the container of 1,000 instances that `audit_container` reads from disk.
    budgetIt(
      'audit_container of a container of 1,000 instances stays under its cap',
      OPTIONS,
      async () => {
        const { client, ref, root } = await openFill();
        const loaded = await loadProject(
          new Roots([root]),
          await findProject(new Roots([root]), 'fill'),
        );
        const built = await runBatch(
          loaded,
          fillOperations(ref, 1000) as never,
          BATCH_IO as never,
        );
        expect(built.errors).toEqual([]);
        // Each call reads a new revision, so neither the drawings nor the audit come from the memo: a cold audit.
        let revision = built.project.revision;
        const call = async (): Promise<number> => {
          writeFileSync(
            join(root, 'fill', 'mapping.json'),
            serialize({ ...built.project, revision: ++revision }),
          );
          const start = performance.now();
          const result = await client.callTool({
            name: 'audit_container',
            arguments: { project: 'fill', ref },
          });
          const ms = performance.now() - start;
          const text = (result.content as { text: string }[])[0]!.text;
          expect(result.isError, text.slice(0, 300)).toBeFalsy();
          return ms;
        };
        await call();
        const times: number[] = [];
        for (let i = 0; i < 3; i++) times.push(await call());
        console.info(
          `budget · audit_container of 1,000 instances: ${median(times).toFixed(0)} ms (cap ${AUDIT_1000_MS} ms)`,
        );
        expect(median(times)).toBeLessThan(AUDIT_1000_MS);
      },
    );
  });

  describe('the plan against one render_container', () => {
    /** Stage #5393 (A1), decision 10: the 48-screen plan over one `render_container` of the same batch (about 1.3 after the fix, 1.4 on `mcp-v0.129.0`, 5.8 before it). */
    const PLAN_OVER_RENDER_MAX = 2;
    const FLOW_24 = JSON.parse(
      readFileSync(join(__dirname, 'fixtures/flow24.json'), 'utf8'),
    ) as Record<string, unknown>[];
    const flowRoots: string[] = [];
    const flowClients: Client[] = [];
    afterAll(async () => {
      for (const c of flowClients) await c.close();
      for (const root of flowRoots) rmSync(root, { recursive: true, force: true });
    });

    /** The fixture twice, the second copy with its own aliases: 48 screens, 456 instances. */
    const twice = (): Record<string, unknown>[] => [
      ...FLOW_24,
      ...(
        JSON.parse(
          JSON.stringify(FLOW_24).replace(/"(\$[A-Za-z0-9_]+)"/g, '"$1b"'),
        ) as Record<string, unknown>[]
      ).map((op) =>
        op.op === 'add_page' ? { ...op, name: `${String(op.name)} copy` } : op,
      ),
    ];

    budgetIt(
      'plan_changes of 48 screens costs at most twice a render_container of the same batch',
      OPTIONS,
      async () => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-plan-ratio-'));
        flowRoots.push(root);
        const dir = join(root, 'flow');
        mkdirSync(join(dir, 'images'), { recursive: true });
        const library = join(__dirname, '../../libraries/material3-compose');
        cpSync(library, join(dir, 'specs', 'material3-compose'), { recursive: true });
        const spec = parseSpecText(
          readFileSync(join(library, 'material3-compose.spec.json'), 'utf8'),
        );
        if (!spec.ok) throw new Error('unreadable library');
        const base = applySpecialization(
          projectWithLayer({
            name: 'Flow',
            now: NOW,
            firstLayer: {
              id: 'cccccccc-0000-4000-8000-000000000001',
              name: 'L',
              color: '#D32F2F',
            },
          }),
          spec.spec,
          { packageSpecName: 'material3-compose.spec.json' },
        );
        writeFileSync(join(dir, 'mapping.json'), serialize(base));
        const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
        await createServer({ roots: [root] }).connect(serverSide);
        const client = new Client({ name: 'test', version: '0' });
        await client.connect(clientSide);
        flowClients.push(client);
        const operations = twice();
        const timed = async (name: string, args: Record<string, unknown>) => {
          const start = performance.now();
          const result = await client.callTool({ name, arguments: args }, undefined, {
            timeout: 600_000,
          });
          const ms = performance.now() - start;
          expect(result.isError, JSON.stringify(result.content).slice(0, 400)).not.toBe(
            true,
          );
          return ms;
        };
        const plan = () =>
          timed('plan_changes', { project: 'flow', operations, detail: 'compact' });
        const render = () =>
          timed('render_container', { project: 'flow', ref: '$s0b', operations });
        await plan();
        await render();
        const plans: number[] = [];
        const renders: number[] = [];
        for (let i = 0; i < 3; i++) {
          plans.push(await plan());
          renders.push(await render());
        }
        const ratio = median(plans) / median(renders);
        console.info(
          `budget · plan_changes of 48 screens ${median(plans).toFixed(0)} ms over render_container ${median(renders).toFixed(0)} ms: ${ratio.toFixed(2)}× (cap ${PLAN_OVER_RENDER_MAX}×)`,
        );
        expect(ratio, 'ratio plan / render').toBeLessThan(PLAN_OVER_RENDER_MAX + 1e-9);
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
      'a library update that changes no used component lays out no tree and costs under 4× a plain batch on 4,000 markings',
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
        // Structural guard (stage #4157, decision 18): no tree was laid out, so the markings are the very array of `before`.
        const probe = await prepareBatch(workspace, location, update, {
          now: () => Date.now(),
        });
        expect(probe.result.errors).toEqual([]);
        expect(probe.result.project.markings).toBe(probe.result.before.markings);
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

  describe('the parse cache', () => {
    const roots: string[] = [];
    afterAll(() => {
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    // Stage #4074, decision 13 (MP2): a warm `list_projects` over the 10,000-marking `buildLargeProject` written to disk. The
    // parse, the validation and the hash are cached by text, so the call only reads the file and compares it. MP2's
    // measurement (median of 7 calls, 3 runs): 37 to 65 ms warm (~60 ms) against 350 to 500 ms for the first call; cap = 3× the
    // measurement = 180 ms.
    budgetIt(
      'a warm list_projects on 10,000 markings stays under the cap',
      OPTIONS,
      async () => {
        const root = mkdtempSync(join(tmpdir(), 'mapping-warm-'));
        roots.push(root);
        mkdirSync(join(root, 'big'));
        writeFileSync(
          join(root, 'big', 'mapping.json'),
          serialize(buildLargeProject({ images: 400 })),
        );
        const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
        await createServer({ roots: [root] }).connect(serverSide);
        const client = new Client({ name: 'test', version: '0' });
        await client.connect(clientSide);
        const call = async (): Promise<number> => {
          const start = performance.now();
          const reply = await client.callTool({ name: 'list_projects', arguments: {} });
          const ms = performance.now() - start;
          expect(reply.isError).not.toBe(true);
          return ms;
        };
        const cold = await call();
        const times: number[] = [];
        for (let i = 0; i < 7; i++) times.push(await call());
        console.info(
          `budget · warm list_projects on 10,000 markings: ${median(times).toFixed(0)} ms, cold ${cold.toFixed(0)} ms (cap ${WARM_LIST_PROJECTS_MS} ms)`,
        );
        expect(median(times)).toBeLessThan(WARM_LIST_PROJECTS_MS);
        await client.close();
      },
    );
  });
  describe('the package cache', () => {
    const roots: string[] = [];
    afterAll(() => {
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    // Stage #4074, decision 20 (MP4): the repeat batch that applies an unchanged package reads and validates nothing again.
    budgetIt(
      'a repeat apply_specialization of an unchanged package costs a fraction of the first',
      OPTIONS,
      async () => {
        // The package is copied just before the first batch: the clock is an hour ahead so its files are old enough to be
        // cached (a package changed in the last two seconds never is).
        const real = Date.now.bind(Date);
        const clock = vi.spyOn(Date, 'now').mockImplementation(() => real() + 3_600_000);
        const firsts: number[] = [];
        const seconds: number[] = [];
        for (let round = 0; round < 3; round++) {
          const root = mkdtempSync(join(tmpdir(), 'mapping-pkgperf-'));
          roots.push(root);
          mkdirSync(join(root, 'projeto'));
          writeFileSync(
            join(root, 'projeto', 'mapping.json'),
            serialize(
              projectWithLayer({
                name: 'Empty',
                now: NOW,
                firstLayer: {
                  id: 'cccccccc-0000-4000-8000-000000000001',
                  name: 'Free',
                  color: '#D32F2F',
                },
              }),
            ),
          );
          cpSync(
            resolve('libraries/material3-compose'),
            join(root, 'material3-compose'),
            {
              recursive: true,
            },
          );
          const workspace = new Roots([root]);
          const location = await findProject(workspace, 'projeto');
          const operations = [
            { op: 'apply_specialization', file: 'material3-compose' },
          ] as Operation[];
          const batchMs = async (): Promise<number> => {
            const start = performance.now();
            const prepared = await prepareBatch(workspace, location, operations, {
              now: () => Date.now(),
            });
            const ms = performance.now() - start;
            expect(prepared.result.errors).toEqual([]);
            return ms;
          };
          firsts.push(await batchMs());
          seconds.push(await batchMs());
        }
        clock.mockRestore();
        const ratio = median(seconds) / median(firsts);
        console.info(
          `budget · repeat apply_specialization of material3-compose: first ${median(firsts).toFixed(0)} ms · repeat ${median(seconds).toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (cap ${REPEAT_PACKAGE_RATIO}×)`,
        );
        expect(ratio, 'ratio repeat / first').toBeLessThan(REPEAT_PACKAGE_RATIO);
      },
    );
  });
});
