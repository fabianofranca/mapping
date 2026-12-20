import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addContainer, createMarking, serialize } from '../../src/model';
import { runBatch, type BatchResult } from '../../mcp/batch';
import { operationSchema, type Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { Refs } from '../../mcp/items';
import { markingRow } from '../../mcp/views';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// Stage #5491, A1: `create_marking` and `update_marking` accept the marking's own `align`, `justify`, `weight` and
// `span` (`null` clears one on an update), `get_marking` returns the ones set, and a value outside the set is
// `invalid-arguments` at the key. "Direct" is the batch (`runBatch`).

const IMAGE = 'bbbbbbbb-0000-4000-8000-000000000001';
const LAYER = 'cccccccc-0000-4000-8000-000000000001';
const BOX = 'dddddddd-0000-4000-8000-000000000001';

let base: string;
let loaded: LoadedProject;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-child-layout-'));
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

describe('update_marking and create_marking: the marking’s own layout', () => {
  it('update_marking stores only the keys given and null clears one', async () => {
    const set = await run([update({ weight: 2, align: 'center', span: 3 })]);
    expect(set.errors).toEqual([]);
    expect(box(set)).toMatchObject({ weight: 2, align: 'center', span: 3 });
    expect('justify' in box(set)).toBe(false);
    const cleared = await run([
      update({ weight: 2, align: 'center' }),
      update({ align: null }),
    ]);
    expect(cleared.errors).toEqual([]);
    expect(box(cleared).weight).toBe(2);
    expect('align' in box(cleared)).toBe(false);
  });

  it('create_marking stores the keys given', async () => {
    const result = await run([
      {
        op: 'create_marking',
        as: '$m',
        container: IMAGE,
        rect: { x: 300, y: 100, width: 80, height: 40 },
        justify: 'end',
        weight: 1.5,
      } as Operation,
    ]);
    expect(result.errors).toEqual([]);
    const id = (result.aliases.get('$m') as { id: string }).id;
    expect(box(result, id)).toMatchObject({ justify: 'end', weight: 1.5 });
    expect('span' in box(result, id)).toBe(false);
  });

  it('the marking view returns the keys set and none when unset', async () => {
    const set = await run([update({ align: 'stretch', span: 2 })]);
    const refs = new Refs({ ...loaded, project: set.project });
    const view = markingRow(refs, box(set)) as unknown as Record<string, unknown>;
    expect(view).toMatchObject({ align: 'stretch', span: 2 });
    expect('weight' in view).toBe(false);
  });

  it.each([
    ['update_marking', 'align', 'middle'],
    ['update_marking', 'justify', 'left'],
    ['update_marking', 'weight', 0],
    ['update_marking', 'span', 0],
    ['update_marking', 'span', 1.5],
    ['create_marking', 'align', 'center2'],
    ['create_marking', 'weight', -1],
  ])('%s with %s = %j is invalid-arguments at the key', (op, key, value) => {
    const operation =
      op === 'update_marking'
        ? { op, marking: BOX, [key]: value }
        : {
            op,
            container: IMAGE,
            rect: { x: 1, y: 1, width: 20, height: 20 },
            [key]: value,
          };
    const parsed = operationSchema.safeParse(operation);
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues[0]?.path).toEqual([key]);
  });

  it('create_tree takes the keys on a node as the tree check reads them', () => {
    expect(
      operationSchema.safeParse({
        op: 'create_tree',
        container: IMAGE,
        tree: { type: 'lib/box', align: 'center', weight: 2, span: 2 },
      }).success,
    ).toBe(true);
  });
});
