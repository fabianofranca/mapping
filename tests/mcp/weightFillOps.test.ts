import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addContainer, checkIntentTree, createMarking, serialize } from '../../src/model';
import { runBatch, type BatchResult } from '../../mcp/batch';
import { operationSchema, type Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { Refs } from '../../mcp/items';
import { markingRow } from '../../mcp/views';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// Stage #5622, WF1: `create_marking`, `update_marking`, `create_tree` and `update_tree` accept `weightFill` (`null`
// clears it), `get_marking` returns it when set, and a non-boolean is `invalid-arguments` at the key.

const IMAGE = 'bbbbbbbb-0000-4000-8000-000000000001';
const LAYER = 'cccccccc-0000-4000-8000-000000000001';
const BOX = 'dddddddd-0000-4000-8000-000000000001';

let base: string;
let loaded: LoadedProject;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-weight-fill-'));
  const dir = join(base, 'screens');
  mkdirSync(dir, { recursive: true });
  let p = projectWithLayer({
    name: 'Screens',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  p = addContainer(p, { id: IMAGE, file: 'images/photo.png', width: 600, height: 400 });
  p = createMarking(p, {
    id: BOX,
    containerId: IMAGE,
    rect: { x: 100, y: 100, width: 100, height: 40 },
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  const roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'screens'));
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

const io = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};
const run = (operations: Operation[]): Promise<BatchResult> =>
  runBatch(loaded, operations, io);
const box = (r: BatchResult, id = BOX) => r.project.markings.find((m) => m.id === id)!;
const update = (extra: Record<string, unknown>): Operation =>
  ({ op: 'update_marking', marking: BOX, ...extra }) as Operation;

describe('weightFill on the marking operations', () => {
  it('update_marking with weightFill false stores it, null clears it', async () => {
    const set = await run([update({ weight: 1, weightFill: false })]);
    expect(set.errors).toEqual([]);
    expect(box(set)).toMatchObject({ weight: 1, weightFill: false });
    const cleared = await run([
      update({ weight: 1, weightFill: false }),
      update({ weightFill: null }),
    ]);
    expect(cleared.errors).toEqual([]);
    expect('weightFill' in box(cleared)).toBe(false);
    expect(box(cleared).weight).toBe(1);
  });

  it('create_marking stores it', async () => {
    const result = await run([
      {
        op: 'create_marking',
        as: '$m',
        container: IMAGE,
        rect: { x: 300, y: 100, width: 80, height: 40 },
        weight: 1,
        weightFill: false,
      } as Operation,
    ]);
    expect(result.errors).toEqual([]);
    const id = (result.aliases.get('$m') as { id: string }).id;
    expect(box(result, id)).toMatchObject({ weight: 1, weightFill: false });
  });

  it('the marking view returns it when set and not when unset', async () => {
    const set = await run([update({ weightFill: false })]);
    const refs = new Refs({ ...loaded, project: set.project });
    const view = markingRow(refs, box(set)) as unknown as Record<string, unknown>;
    expect(view.weightFill).toBe(false);
    const unset = await run([update({ weight: 1 })]);
    const row = markingRow(
      new Refs({ ...loaded, project: unset.project }),
      box(unset),
    ) as unknown as Record<string, unknown>;
    expect('weightFill' in row).toBe(false);
  });

  it.each([
    ['update_marking', 'no'],
    ['update_marking', 0],
    ['create_marking', 'false'],
  ])('%s with weightFill = %j is invalid-arguments at the key', (op, value) => {
    const operation =
      op === 'update_marking'
        ? { op, marking: BOX, weightFill: value }
        : {
            op,
            container: IMAGE,
            rect: { x: 1, y: 1, width: 20, height: 20 },
            weightFill: value,
          };
    const parsed = operationSchema.safeParse(operation);
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues[0]?.path).toEqual(['weightFill']);
  });

  it('create_tree and update_tree take it on a node', () => {
    expect(
      operationSchema.safeParse({
        op: 'create_tree',
        container: IMAGE,
        tree: { type: 'lib/box', weight: 1, weightFill: false },
      }).success,
    ).toBe(true);
    const ok = checkIntentTree({ type: 'lib/box', weight: 1, weightFill: false });
    expect(ok.problems).toEqual([]);
    expect(ok.nodes[0]?.weightFill).toBe(false);
    const bad = checkIntentTree({ type: 'lib/box', weightFill: 'no' });
    expect(bad.problems).toHaveLength(1);
    expect(bad.problems[0]?.message).toContain('weightFill');
  });
});
