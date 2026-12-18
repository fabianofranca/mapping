import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exampleFiles } from '../../scripts/exampleProject.mjs';
import { ok } from './proposalSupport';
import { connect, type Connection } from './workspace';

// The premise of R116.1 (3.2 of #5465): on the example project a move that leaves a gap of 5 between two markings of a
// column gives a `spacing.scale` finding in the `design` key of the plan. A set whose members overlap beyond the
// tolerance is `free` and has no gaps (decision 7 of #3587): the Settings screen's top level overlaps by 16 units
// (Preferences over Your account), so the same kind of move there is silent, and the step must not use it.

let base = '';
let mcp: Connection;

interface Listed {
  markings: { ref: string; name: string; rect: Rect }[];
}
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Plan {
  valid: boolean;
  design?: {
    should: number;
    items: { check: string; rule: string; severity: string; measured: { gap: number } }[];
  };
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'example-spacing-'));
  const dir = join(base, 'full-example');
  for (const [path, bytes] of await exampleFiles()) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes);
  }
  mcp = await connect([base]);
}, 60_000);

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

async function moved(container: string, name: string, y: number): Promise<Plan> {
  const listed = ok(
    await mcp.call<Listed>('list_markings', { project: 'full-example', container }),
  );
  const marking = listed.markings.find((m) => m.name === name)!;
  return ok(
    await mcp.call<Plan>('plan_changes', {
      project: 'full-example',
      operations: [
        { op: 'update_marking', marking: marking.ref, rect: { ...marking.rect, y } },
      ],
    }),
  );
}

describe('the gaps of the example screens', () => {
  it('Order again moved to leave a gap of 5 under Item 2 gives one spacing.scale finding', async () => {
    const plan = await moved('Order details', 'Order again', 453);
    expect(plan.valid).toBe(true);
    expect(
      plan.design?.items.map((i) => [i.check, i.rule, i.severity, i.measured.gap]),
    ).toEqual([['spacing-off-scale', 'spacing.scale', 'should', 5]]);
  });

  it('Display name moved to leave a gap of 5 on Settings gives none: its top level overlaps, so it is free', async () => {
    const plan = await moved('Settings', 'Display name', 159);
    expect(plan.valid).toBe(true);
    expect(plan.design).toBeUndefined();
  });
});
