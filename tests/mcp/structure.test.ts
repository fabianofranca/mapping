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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applySpecialization,
  parseSpecText,
  serialize,
  type Marking,
  type Project,
} from '../../src/model';
import { runBatch, type BatchResult } from '../../mcp/batch';
import { planChanges } from '../../mcp/changes';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { acceptAllAndApply, propose } from './proposalSupport';
import { connect, type Connection } from './workspace';
import { projectWithLayer } from '../support/projectWithLayer';

// MS6 (decisions 7 and 14 of #3087): the MCP stores the parent of a materialized marking. `create_marking.inside`
// sets it (a slot of a materialized marking, or an observation marking), without `inside` the creation rule
// applies, `update_marking.parent` and `slot` change it, and `get_marking` reads the nature and the slot.

const LIBRARY = resolve('tests/fixtures/structure');
const LAYER = 'cccccccc-0000-4000-8000-000000000001';

let base: string;
let roots: Roots;
let loaded: LoadedProject;
let mcp: Connection;

const dir = () => join(base, 'estrutura');

function project(): Project {
  const parsed = parseSpecText(
    readFileSync(join(LIBRARY, 'structure.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid structure spec');
  const p = projectWithLayer({
    name: 'Structure',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  return applySpecialization(p, parsed.spec, {
    packageSpecName: 'structure.spec.json',
  });
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-structure-'));
  mkdirSync(join(dir(), 'specs'), { recursive: true });
  cpSync(LIBRARY, join(dir(), 'specs', 'structure'), { recursive: true });
  // The tile gets a component minimum in this copy only (the shared fixture has none).
  const tileFile = join(dir(), 'specs', 'structure', 'components', 'tile.json');
  const tile = JSON.parse(readFileSync(tileFile, 'utf8')) as Record<string, unknown>;
  writeFileSync(
    tileFile,
    JSON.stringify({ ...tile, minSize: { width: 40, height: 20 } }, null, 2),
  );
  writeFileSync(join(dir(), 'mapping.json'), serialize(project()));
  roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'estrutura'));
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
  width: 600,
  height: 500,
  background: '#FFFFFF',
};

const type = (id: string) => ({ type: `structure/${id}` });

/** The bare observation marking `$area` and a `panel` (`$panel`, two slots) inside it, by the creation rule. */
const SCENE: Operation[] = [
  SCREEN,
  {
    op: 'create_marking',
    as: '$area',
    container: '$screen',
    rect: { x: 10, y: 10, width: 560, height: 300 },
    name: 'Area',
  },
  {
    op: 'create_marking',
    as: '$panel',
    container: '$screen',
    rect: { x: 20, y: 20, width: 300, height: 100 },
    annotation: type('panel'),
  },
];

const marking = (result: BatchResult, alias: string): Marking => {
  const id = (result.aliases.get(alias) as { id: string }).id;
  return result.project.markings.find((m) => m.id === id)!;
};
const idOf = (result: BatchResult, alias: string) => marking(result, alias).id;

describe('create_marking `inside` stores the parent', () => {
  it('inside an observation marking, the parent is stored and the child is born centered', async () => {
    const result = await run([
      SCREEN,
      SCENE[1]!,
      {
        op: 'create_marking',
        as: '$panel',
        inside: '$area',
        annotation: type('panel'),
      },
    ]);
    expect(result.errors).toEqual([]);
    const panel = marking(result, '$panel');
    expect(panel.parentId).toBe(idOf(result, '$area'));
    expect(panel.slot).toBeUndefined();
    // The component's size (300 × 100), centered in the area (10, 10, 560 × 300).
    expect(panel.rect).toEqual({ x: 140, y: 110, width: 300, height: 100 });
  });

  it('inside a floating or decorative marking is invalid-parent, explained', async () => {
    for (const flag of ['floating', 'decorative'] as const) {
      const result = await run([
        SCREEN,
        {
          op: 'create_marking',
          as: '$flagged',
          container: '$screen',
          rect: { x: 10, y: 10, width: 300, height: 200 },
        },
        { op: 'update_marking', marking: '$flagged', [flag]: true },
        {
          op: 'create_marking',
          inside: '$flagged',
          annotation: type('panel'),
        },
      ]);
      expect(
        result.errors.map((e) => e.code),
        flag,
      ).toEqual(['invalid-parent']);
    }
  });

  it('inside an observation marking, `slot` is invalid-arguments', async () => {
    const result = await run([
      SCREEN,
      SCENE[1]!,
      {
        op: 'create_marking',
        inside: '$area',
        slot: 'left',
        annotation: type('panel'),
      },
    ]);
    expect(result.errors.map((e) => e.code)).toEqual(['invalid-arguments']);
  });

  it('inside a slot of a materialized marking, the parent and the slot are stored', async () => {
    const result = await run([
      ...SCENE,
      {
        op: 'create_marking',
        as: '$left',
        inside: '$panel',
        slot: 'left',
        annotation: type('tile'),
      },
      {
        op: 'create_marking',
        as: '$right',
        inside: '$panel',
        slot: 'right',
        annotation: type('tile'),
      },
    ]);
    expect(result.errors).toEqual([]);
    expect(marking(result, '$panel').parentId).toBe(idOf(result, '$area'));
    expect(marking(result, '$left')).toMatchObject({
      parentId: idOf(result, '$panel'),
      slot: 'left',
    });
    expect(marking(result, '$right')).toMatchObject({
      parentId: idOf(result, '$panel'),
      slot: 'right',
    });
  });

  it('without `inside`, the creation rule gives today’s tree with the slot written', async () => {
    const result = await run([
      ...SCENE,
      {
        op: 'create_marking',
        as: '$tile',
        container: '$screen',
        rect: { x: 40, y: 40, width: 80, height: 40 },
        annotation: type('tile'),
      },
    ]);
    expect(result.errors).toEqual([]);
    expect(marking(result, '$tile')).toMatchObject({
      parentId: idOf(result, '$panel'),
      slot: 'left',
    });
  });
});

describe('update_marking `parent` and `slot`', () => {
  const LOOSE: Operation[] = [
    ...SCENE,
    {
      op: 'create_marking',
      as: '$tile',
      container: '$screen',
      rect: { x: 400, y: 400, width: 80, height: 40 },
      annotation: type('tile'),
    },
  ];

  it('sets the stored parent and slot, and `parent: null` makes the marking loose', async () => {
    const set = await run([
      ...LOOSE,
      { op: 'update_marking', marking: '$tile', parent: '$panel', slot: 'right' },
    ]);
    expect(set.errors).toEqual([]);
    expect(marking(set, '$tile')).toMatchObject({
      parentId: idOf(set, '$panel'),
      slot: 'right',
    });
    const loose = await run([
      ...LOOSE,
      { op: 'update_marking', marking: '$tile', parent: '$panel', slot: 'right' },
      { op: 'update_marking', marking: '$tile', parent: null },
    ]);
    expect(loose.errors).toEqual([]);
    const tile = marking(loose, '$tile');
    expect(tile.parentId).toBeNull();
    expect(tile.slot).toBeUndefined();
  });

  it('a clipping strip with four tiles warns, for the third and the fourth, that they did not fit (CL1 6.8)', async () => {
    const tile = (alias: string, name: string): Operation =>
      ({
        op: 'create_marking',
        as: alias,
        container: '$screen',
        inside: '$s',
        name,
        annotation: type('tile'),
      }) as Operation;
    const result = await run([
      SCREEN,
      {
        op: 'create_marking',
        as: '$s',
        container: '$screen',
        name: 'Strip',
        annotation: type('strip'),
        rect: { x: 20, y: 230, width: 200, height: 60 },
      } as Operation,
      tile('$t1', 'S1'),
      tile('$t2', 'S2'),
      tile('$t3', 'S3'),
      tile('$t4', 'S4'),
    ]);
    expect(result.errors).toEqual([]);
    const warned = (index: number) =>
      result.deprecations.filter(
        (d) => d.index === index && d.code === 'ignored-argument',
      );
    expect(warned(2)).toEqual([]);
    expect(warned(3)).toEqual([]);
    expect(warned(4)).toHaveLength(1);
    expect(warned(5)).toHaveLength(1);
  });

  it('plan_changes and propose_changes report the same two warnings for the clipping strip of R57.10 (CL1)', async () => {
    const tile = (alias: string, name: string): Operation =>
      ({
        op: 'create_marking',
        as: alias,
        container: '$screen',
        inside: '$s',
        name,
        annotation: type('tile'),
      }) as Operation;
    const operations: Operation[] = [
      { ...SCREEN, width: 400, height: 300 } as Operation,
      {
        op: 'create_marking',
        container: '$screen',
        name: 'Area',
        rect: { x: 10, y: 10, width: 380, height: 200 },
      } as Operation,
      {
        op: 'create_marking',
        as: '$s',
        container: '$screen',
        name: 'Strip',
        annotation: type('strip'),
        rect: { x: 20, y: 230, width: 200, height: 60 },
      } as Operation,
      tile('$t1', 'S1'),
      tile('$t2', 'S2'),
      tile('$t3', 'S3'),
      tile('$t4', 'S4'),
    ];
    const ignored = (
      warnings: readonly { code?: string; [key: string]: unknown }[] | undefined,
    ) => (warnings ?? []).filter((w) => w.code === 'ignored-argument').map((w) => w.op);
    const plan = await planChanges(roots, loaded.location, operations, () =>
      Date.parse(NOW),
    );
    expect(plan.valid, JSON.stringify(plan)).toBe(true);
    expect(ignored(plan.warnings as never)).toEqual([5, 6]);
    const proposed = await propose(mcp, 'estrutura', operations);
    expect(ignored(proposed.warnings)).toEqual([5, 6]);
  });

  it('is no longer an ignored argument', async () => {
    const result = await run([
      ...LOOSE,
      { op: 'update_marking', marking: '$tile', parent: '$panel', slot: 'left' },
    ]);
    expect(result.deprecations.filter((d) => d.code === 'ignored-argument')).toEqual([]);
  });

  it('`move_marking` orders the children after the parent is set', async () => {
    const result = await run([
      ...LOOSE,
      { op: 'update_marking', marking: '$tile', parent: '$panel', slot: 'left' },
      {
        op: 'create_marking',
        as: '$second',
        inside: '$panel',
        slot: 'left',
        annotation: type('tile'),
      },
      { op: 'move_marking', marking: '$second', index: 0 },
    ]);
    expect(result.errors).toEqual([]);
    const order = result.project.markings
      .filter((m) => m.parentId === idOf(result, '$panel'))
      .map((m) => m.id);
    expect(order).toEqual([idOf(result, '$second'), idOf(result, '$tile')]);
  });

  it('`parent-by-geometry` on an observation marking, `slot-missing` on a bad slot, `invalid-parent` on a decorative parent', async () => {
    const byGeometry = await run([
      ...LOOSE,
      { op: 'update_marking', marking: '$area', parent: '$panel' },
    ]);
    expect(byGeometry.errors.map((e) => e.code)).toEqual(['parent-by-geometry']);
    const missing = await run([
      ...LOOSE,
      { op: 'update_marking', marking: '$tile', parent: '$panel', slot: 'nope' },
    ]);
    expect(missing.errors.map((e) => e.code)).toEqual(['slot-missing']);
    const noSlot = await run([
      ...LOOSE,
      { op: 'update_marking', marking: '$tile', parent: '$panel' },
    ]);
    expect(noSlot.errors.map((e) => e.code)).toEqual(['slot-missing']);
    const decorative = await run([
      ...LOOSE,
      {
        op: 'create_marking',
        as: '$frame',
        container: '$screen',
        rect: { x: 330, y: 330, width: 100, height: 100 },
        decorative: true,
      },
      { op: 'update_marking', marking: '$tile', parent: '$frame' },
    ]);
    expect(decorative.errors.map((e) => e.code)).toEqual(['invalid-parent']);
  });

  it('`locked` when a locked marking would change space', async () => {
    const result = await run([
      ...LOOSE,
      {
        op: 'add_container',
        as: '$other',
        name: 'Other',
        width: 600,
        height: 500,
        background: '#FFFFFF',
      },
      {
        op: 'create_marking',
        as: '$otherPanel',
        container: '$other',
        rect: { x: 20, y: 20, width: 300, height: 100 },
        annotation: type('panel'),
      },
      { op: 'update_marking', marking: '$tile', locked: true },
      {
        op: 'update_marking',
        marking: '$tile',
        parent: '$otherPanel',
        slot: 'left',
      },
    ]);
    expect(result.errors.map((e) => e.code)).toEqual(['locked']);
  });

  it('`parent` with a `rect` keeps the marking size: the rect gives no `rect-too-small` to a component marking', async () => {
    const result = await run([
      ...LOOSE,
      {
        op: 'update_marking',
        marking: '$tile',
        parent: '$panel',
        slot: 'right',
        rect: { x: 30, y: 30, width: 10, height: 10 },
      },
    ]);
    expect(result.errors.map((e) => e.code)).not.toContain('rect-too-small');
  });

  it('`slot` without `parent` is invalid-arguments', async () => {
    const result = await run([
      ...LOOSE,
      { op: 'update_marking', marking: '$tile', slot: 'left' },
    ]);
    expect(result.errors.map((e) => e.code)).toEqual(['invalid-arguments']);
  });
});

describe('plan_changes, propose_changes and the reads agree with the model', () => {
  const operations: Operation[] = [
    ...SCENE,
    {
      op: 'create_marking',
      as: '$left',
      inside: '$panel',
      slot: 'left',
      annotation: type('tile'),
    },
    {
      op: 'create_marking',
      as: '$right',
      inside: '$panel',
      slot: 'right',
      annotation: type('tile'),
    },
  ];

  it('plan_changes is valid and propose + accept + apply store the same structure', async () => {
    const plan = await planChanges(roots, loaded.location, operations, () =>
      Date.parse(NOW),
    );
    expect(plan.valid, JSON.stringify(plan)).toBe(true);
    const planned = await run(operations);
    const proposed = await propose(mcp, 'estrutura', operations);
    expect(proposed.valid, JSON.stringify(proposed)).toBe(true);
    const saved = acceptAllAndApply(dir(), proposed.proposal.id);
    const shape = (p: Project) => {
      const names = new Map(p.markings.map((m) => [m.id, m.name]));
      return p.markings
        .map((m) => ({
          name: m.name,
          parent: m.parentId === null ? null : (names.get(m.parentId) ?? '?'),
          slot: m.slot ?? null,
          rect: m.rect,
        }))
        .sort((a, b) => a.rect.x - b.rect.x || a.rect.y - b.rect.y);
    };
    expect(saved.markings).toHaveLength(4);
    expect(
      saved.markings
        .filter((m) => m.slot !== undefined)
        .map((m) => m.slot)
        .sort(),
    ).toEqual(['left', 'right']);
    expect(shape(saved).map((m) => [m.parent, m.slot])).toEqual(
      shape(planned.project).map((m) => [m.parent, m.slot]),
    );
  });

  it('get_marking gives `nature`, and `slot` with `slotStored` on a child of a materialized marking', async () => {
    const saved = JSON.parse(readFileSync(join(dir(), 'mapping.json'), 'utf8')) as {
      markings: {
        id: string;
        name: string | null;
        slot?: string;
        parentId: string | null;
      }[];
    };
    const code = (id: string) => id.replaceAll('-', '').slice(0, 8);
    const child = saved.markings.find((m) => m.slot === 'left')!;
    const area = saved.markings.find((m) => m.name === 'Area')!;
    const panel = saved.markings.find((m) => m.id === child.parentId)!;
    const read = async (id: string) => {
      const result = await mcp.client.callTool({
        name: 'get_marking',
        arguments: { project: 'estrutura', ref: `mapping://estrutura/m/${code(id)}` },
      });
      expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
      const text = (result.content as { type: string; text?: string }[]).find(
        (c) => c.type === 'text',
      )!.text!;
      return JSON.parse(text) as Record<string, unknown>;
    };
    expect(await read(area.id)).toMatchObject({ nature: 'observation' });
    expect(await read(panel.id)).toMatchObject({ nature: 'materialized' });
    const childView = await read(child.id);
    expect(childView).toMatchObject({
      nature: 'materialized',
      slot: { id: 'left' },
      slotStored: true,
    });
  });
});

describe('a clipping strip on a project that already has the scene (CL1, R57.10 of the tester)', () => {
  it('warns, for the third and the fourth tile, that they did not fit', async () => {
    const named = (name: string, extra: object): Operation =>
      ({
        op: 'create_marking',
        name,
        container: 'Screen',
        annotation: type('tile'),
        ...extra,
      }) as Operation;
    const operations: Operation[] = [
      {
        op: 'create_marking',
        as: '$s',
        container: 'Screen',
        name: 'Strip',
        annotation: type('strip'),
        rect: { x: 20, y: 400, width: 200, height: 60 },
      } as Operation,
      ...['S1', 'S2', 'S3', 'S4'].map((n) => named(n, { inside: '$s' })),
    ];
    const reply = await mcp.call<{
      valid: boolean;
      warnings?: { code: string; op: number }[];
    }>('plan_changes', { project: 'estrutura', operations });
    const plan = reply.data;
    expect(plan.valid, JSON.stringify(plan)).toBe(true);
    const ignored = (plan.warnings ?? []).filter((w) => w.code === 'ignored-argument');
    expect(ignored.map((w) => w.op)).toEqual([3, 4]);
  });
});
