import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentDrawings, Project } from '../../src/model';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { serveRoots } from './createTreeSupport';
import type { Connection } from './workspace';

// The cost of the plan's design audit (stage #5393, A1, decisions 7, 8 and 10): the contrast checks read the other
// drawing modes, and each one is drawn for the changed container alone, never for the whole project. The count of
// instances drawn for another mode is what holds it (5,472 on `main` for the 24-screen fixture: 24 drawings of the
// whole project; 228 after: the component instances of the 24 changed containers, once per other mode).

type Drawer = (loaded: { project: Project }, containerId?: string) => ComponentDrawings;
const drawn = vi.hoisted(() => ({
  sizes: [] as number[],
  /** Every container drawn alone, compared with its entries in the whole-project drawing of the same project. */
  compare: false,
  compared: 0,
  mismatches: [] as string[],
  /** The instances drawn alone for the library apart (decision 25 of #5441). */
  alone: 0,
}));

vi.mock('../../mcp/drawings', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../mcp/drawings')>();
  // A drawing of a project with a pinned container is a drawing made for another mode: the fixture pins none.
  const record = (loaded: { project: Project }, out: ComponentDrawings) => {
    drawn.alone += loaded.project.markings.filter((m) =>
      m.id.startsWith('stock:'),
    ).length;
    if (loaded.project.containers.some((c) => c.drawingMode !== undefined)) {
      drawn.sizes.push(out.size);
    }
    return out;
  };
  return {
    ...original,
    projectDrawings: ((loaded) =>
      record(loaded, original.projectDrawings(loaded as never))) as Drawer,
    containerDrawings: ((loaded, containerId) => {
      const alone = original.containerDrawings(loaded as never, containerId!);
      if (drawn.compare) {
        const whole = original.projectDrawings(loaded as never);
        for (const [id, drawing] of alone) {
          drawn.compared += 1;
          if (JSON.stringify(drawing) !== JSON.stringify(whole.get(id)))
            drawn.mismatches.push(id);
        }
      }
      return record(loaded, alone);
    }) as Drawer,
  };
});

const LIBRARY = join(__dirname, '../../libraries/material3-compose');
const FLOW = JSON.parse(
  readFileSync(join(__dirname, 'fixtures/flow24.json'), 'utf8'),
) as Record<string, unknown>[];

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let root: string;
let mcp: Connection;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-plan-cost-'));
  const dir = join(root, 'flow');
  mkdirSync(join(dir, 'images'), { recursive: true });
  cpSync(LIBRARY, join(dir, 'specs', 'material3-compose'), { recursive: true });
  const spec = parseSpecText(
    readFileSync(join(LIBRARY, 'material3-compose.spec.json'), 'utf8'),
  );
  if (!spec.ok) throw new Error('unreadable library');
  let p = projectWithLayer({
    name: 'Flow',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'Free',
      color: '#D32F2F',
    },
  });
  p = applySpecialization(p, spec.spec, {
    packageSpecName: 'material3-compose.spec.json',
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  mcp = await serveRoots([root], [], false);
});

afterAll(async () => {
  await mcp?.close();
});

beforeEach(() => {
  drawn.sizes.length = 0;
  drawn.compared = 0;
  drawn.mismatches.length = 0;
  drawn.alone = 0;
});

const total = () => drawn.sizes.reduce((a, b) => a + b, 0);

describe('the design audit draws only what it audits', () => {
  it('plan_changes draws the changed containers alone for the other modes', async () => {
    const { isError } = await mcp.call<Doc>('plan_changes', {
      project: 'flow',
      operations: FLOW,
    });
    expect(isError).toBe(false);
    expect(total()).toBe(228);
  });

  it('plan_changes with a proposal and revise_proposal draw only their changed containers', async () => {
    const proposed = await mcp.call<Doc>('propose_changes', {
      project: 'flow',
      title: 'Cost',
      operations: FLOW,
      detail: 'full',
    });
    expect(proposed.isError).toBe(false);
    const reference = proposed.data.proposal.ref as string;
    const container = (proposed.data.created as Doc[]).find(
      (c) => c.kind === 'container',
    )!;
    const operations = [
      { op: 'update_container', container: container.ref, name: 'Renamed screen' },
    ];
    drawn.sizes.length = 0;
    const plan = await mcp.call<Doc>('plan_changes', {
      project: 'flow',
      proposal: reference,
      operations,
    });
    expect(plan.isError).toBe(false);
    const planned = total();
    drawn.sizes.length = 0;
    const revised = await mcp.call<Doc>('revise_proposal', {
      ref: reference,
      operations,
      dryRun: true,
    });
    expect(revised.isError).toBe(false);
    // One changed container: at most its own instances (about 10) once per other mode, never the 228 of the whole flow.
    expect(planned).toBeGreaterThan(0);
    expect(planned).toBeLessThan(40);
    expect(total()).toBeGreaterThan(0);
    expect(total()).toBeLessThan(40);
  });

  it('audit_container draws only that container for the other modes', async () => {
    const proposed = await mcp.call<Doc>('propose_changes', {
      project: 'flow',
      title: 'Audit',
      operations: FLOW,
      detail: 'full',
    });
    const container = (proposed.data.created as Doc[]).find(
      (c) => c.kind === 'container',
    )!;
    drawn.sizes.length = 0;
    const audit = await mcp.call<Doc>('audit_container', {
      ref: container.ref,
      proposal: proposed.data.proposal.ref,
    });
    expect(audit.isError).toBe(false);
    expect(total()).toBeGreaterThan(0);
    expect(total()).toBeLessThan(40);
  });

  it('draws an instance alone only when a finding names it, one per type and values', async () => {
    const { isError } = await mcp.call<Doc>('plan_changes', {
      project: 'flow',
      operations: FLOW,
    });
    expect(isError).toBe(false);
    // Recorded on the 24-screen fixture (decision 25 of #5441): no instance has a finding of its own to compare, so
    // no copy is drawn (the default drawing of every type used to be: one per type per container).
    expect(drawn.alone).toBe(0);
  });

  it('a container drawn alone equals its entries in the whole-project drawing', async () => {
    drawn.compare = true;
    try {
      const { isError } = await mcp.call<Doc>('plan_changes', {
        project: 'flow',
        operations: FLOW,
      });
      expect(isError).toBe(false);
    } finally {
      drawn.compare = false;
    }
    expect(drawn.compared).toBe(228);
    expect(drawn.mismatches).toEqual([]);
  });
});
