import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCREEN_LIBRARIES } from '../support/screenLibraries';
import { ok } from './proposalSupport';
import { connect, type Connection } from './workspace';

// The `design` key of a batch (delivery #4002, decisions 28 and 29): an item about a marking the batch created carries its
// `op` and `node`, equal findings of a container are one item with `count`, and an invalid batch still answers `design`.

interface ItemMarking {
  ref: string;
  name: string;
  op?: number;
  node?: string;
}
interface Item {
  check: string;
  rule: string;
  message: string;
  count?: number;
  markings: ItemMarking[];
}
interface Plan {
  valid: boolean;
  errors?: { code: string; index: number }[];
  design?: {
    must: number;
    should: number;
    items: Item[];
    more: number;
    partial?: boolean;
    hint: string;
  };
}

const lib = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
let root: string;
let mcp: Connection;
let counter = 0;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-design-nodes-'));
  mkdirSync(join(root, 'specializations'));
  cpSync(resolve(lib.dir), join(root, 'specializations', lib.id), { recursive: true });
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

async function newProject(): Promise<string> {
  const name = `nodes-${++counter}`;
  ok(await mcp.call('create_project', { path: `projetos/${name}`, name }));
  return name;
}

const SETUP = [
  { op: 'apply_specialization', file: `specializations/${lib.id}` },
  {
    op: 'add_container',
    as: '$text',
    name: 'Contrast',
    width: 360,
    height: 1100,
    background: { $token: 'on-surface' },
  },
];

/** `n` texts with the background's own color: the same contrast finding on each one. */
const texts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    op: 'create_marking',
    as: `$t${i}`,
    container: '$text',
    annotation: {
      type: 'ui/text',
      values: { text: 'Same as the background', role: 'body' },
    },
    rect: { x: 16, y: 16 + i * 40, width: 328, height: 24 },
  }));

async function plan(operations: unknown[]): Promise<Plan> {
  const project = await newProject();
  return ok(await mcp.call<Plan>('plan_changes', { project, operations }));
}

describe('the design key of a batch: op, node, groups and an invalid batch', () => {
  it('an item about a marking the batch created carries its op', async () => {
    const planned = await plan([...SETUP, ...texts(1)]);
    expect(planned.valid).toBe(true);
    const item = planned.design!.items.find((i) => i.check === 'contrast-low')!;
    expect(item.markings).toHaveLength(1);
    expect(item.markings[0]!.op).toBe(2);
  });

  it('a single finding that marks several items carries count too (CL1, P7)', async () => {
    const button = (i: number) => ({
      op: 'create_marking',
      as: `$b${i}`,
      container: '$text',
      annotation: { type: 'ui/button', values: { label: `Go ${i}` } },
      rect: { x: 16 + i * 8, y: 16, width: 120, height: 48 },
    });
    const planned = await plan([...SETUP, button(0), button(1)]);
    expect(planned.valid).toBe(true);
    const overlap = planned.design!.items.find((i) => i.check === 'overlap')!;
    expect(
      overlap,
      JSON.stringify(planned.design!.items.map((i) => i.check)),
    ).toBeDefined();
    expect(overlap.markings.length).toBeGreaterThan(1);
    expect(overlap.count).toBe(overlap.markings.length);
  });

  it('16 equal findings in one container are one item with 16 markings and count 16', async () => {
    const planned = await plan([...SETUP, ...texts(16)]);
    expect(planned.valid).toBe(true);
    const items = planned.design!.items.filter((i) => i.check === 'contrast-low');
    expect(items).toHaveLength(1);
    expect(items[0]!.markings).toHaveLength(16);
    expect(items[0]!.count).toBe(16);
    expect(items[0]!.markings.map((m) => m.op)).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 2),
    );
    // The counts still count every finding; `more` counts items.
    expect(planned.design!.should + planned.design!.must).toBeGreaterThanOrEqual(16);
  });

  it('a batch with 2 invalid operations of 49 still has design, with partial true', async () => {
    const ops = [...SETUP, ...texts(45)];
    ops.splice(10, 0, { op: 'delete_marking', marking: '$missing' } as never);
    ops.push({ op: 'delete_marking', marking: '$missing' } as never);
    expect(ops).toHaveLength(49);
    const planned = await plan(ops);
    expect(planned.valid).toBe(false);
    expect(planned.errors).toHaveLength(2);
    expect(planned.design).toBeDefined();
    expect(planned.design!.partial).toBe(true);
    expect(planned.design!.hint).toContain('operations that succeeded');
    expect(planned.design!.items.length).toBeGreaterThan(0);
  });

  it('a valid batch has no partial key', async () => {
    const planned = await plan([...SETUP, ...texts(1)]);
    expect('partial' in planned.design!).toBe(false);
  });
});
