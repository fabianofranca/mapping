import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applySpecialization,
  createProject,
  parseSpecText,
  serialize,
  type Project,
  type Rect,
} from '../../src/model';
import { runBatch, type BatchResult } from '../../mcp/batch';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { connect, type Connection } from './workspace';

// The continuous layout in the MCP batch (stage #3136, MZ2, decision 10): the result of each operation is laid
// out, so `plan_changes`, `propose_changes` and the proposal's changes carry the materialized rectangles.

const LIBRARY = resolve('tests/fixtures/materialized-size');
const LAYER = 'cccccccc-0000-4000-8000-000000000001';

let base: string;
let loaded: LoadedProject;
let mcp: Connection;

const dir = () => join(base, 'tamanho');

function project(): Project {
  const parsed = parseSpecText(
    readFileSync(join(LIBRARY, 'materialized-size.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid materialized-size');
  const p = createProject({
    name: 'Size',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  return applySpecialization(p, parsed.spec, {
    packageSpecName: 'materialized-size.spec.json',
  });
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-size-'));
  mkdirSync(join(dir(), 'specs'), { recursive: true });
  cpSync(LIBRARY, join(dir(), 'specs', 'materialized-size'), { recursive: true });
  writeFileSync(join(dir(), 'mapping.json'), serialize(project()));
  const roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'tamanho'));
  mcp = await connect([base]);
});

afterAll(async () => {
  await mcp.close();
  rmSync(base, { recursive: true, force: true });
});

const io = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};
const run = (operations: Operation[]): Promise<BatchResult> =>
  runBatch(loaded, operations, io);

const SCREEN: Operation = {
  op: 'add_container',
  as: '$screen',
  name: 'Screen',
  width: 1000,
  height: 300,
  background: '#FFFFFF',
};
const TYPE = (id: string, values?: Record<string, string>) => ({
  type: `materialized-size/${id}`,
  ...(values ? { values } : {}),
});
const SHORT = 'Ok';
const LONG = 'A much longer label that makes its box and its sibling move';

/** A box with two labels, and a bar loose at x 40, all born with no `rect` or a wrong one. */
const creation = (firstText: string): Operation[] => [
  SCREEN,
  {
    op: 'create_marking',
    as: '$box',
    container: '$screen',
    annotation: TYPE('box'),
    rect: { x: 20, y: 20, width: 20, height: 20 },
  } as Operation,
  {
    op: 'create_marking',
    as: '$a',
    annotationAs: '$aText',
    inside: '$box',
    annotation: TYPE('label', { text: firstText }),
  } as Operation,
  {
    op: 'create_marking',
    as: '$b',
    inside: '$box',
    annotation: TYPE('label', { text: SHORT }),
  } as Operation,
  {
    op: 'create_marking',
    as: '$bar',
    container: '$screen',
    annotation: TYPE('bar'),
    rect: { x: 40, y: 200, width: 10, height: 10 },
  } as Operation,
];

const idOf = (result: BatchResult, alias: string) =>
  (result.aliases.get(alias) as { id: string }).id;
const rectOf = (result: BatchResult, alias: string): Rect =>
  result.project.markings.find((m) => m.id === idOf(result, alias))!.rect;

describe('the batch lays out the result of each operation', () => {
  it('a created tree is at its materialization, with no arrange_marking', async () => {
    const result = await run(creation(SHORT));
    expect(result.errors).toEqual([]);
    const [box, a, b] = [rectOf(result, '$box'), rectOf(result, '$a'), rectOf(result, '$b')];
    expect(a.x).toBe(box.x + 8);
    expect(b.x).toBe(a.x + a.width + 8);
    expect(box.width).toBe(8 + a.width + 8 + b.width + 8);
    // `fill` outside a slot: the room to the image's far edge (1000 - 40).
    expect(rectOf(result, '$bar')).toMatchObject({ x: 40, width: 960, height: 48 });
  });

  it('a batch that edits a label text gives the laid-out rectangles', async () => {
    const short = await run(creation(SHORT));
    const edited = await run([
      ...creation(SHORT),
      {
        op: 'update_annotation',
        annotation: '$aText',
        values: { text: LONG },
      } as Operation,
    ]);
    expect(edited.errors).toEqual([]);
    expect(rectOf(edited, '$a').width).toBeGreaterThan(rectOf(short, '$a').width);
    expect(rectOf(edited, '$box').width).toBeGreaterThan(rectOf(short, '$box').width);
    expect(rectOf(edited, '$b').x).toBe(
      rectOf(edited, '$a').x + rectOf(edited, '$a').width + 8,
    );
  });
});
