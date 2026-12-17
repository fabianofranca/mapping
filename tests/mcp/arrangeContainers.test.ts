import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptAllAndApply,
  ok,
  propose,
  readProject,
  readProposal,
} from './proposalSupport';
import { connect, type Connection } from './workspace';

// `arrange_containers` (stage #4002, E2, decision 35), over stdio: the operation in `plan_changes` and
// `propose_changes`, its refusals, and the container moves the review sees.

interface Plan {
  valid: boolean;
  errors?: { index: number; op: string; code: string; message: string }[];
  summary: string[];
  changes: Record<string, { created: number; updated: number; deleted: number }>;
}

let root: string;
let mcp: Connection;
let counter = 0;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-arrange-'));
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

const SIZES = [
  [100, 50],
  [300, 80],
  [120, 200],
  [90, 60],
  [150, 40],
  [80, 120],
];

/** A project with six containers of different sizes, in a row, accepted and applied. */
async function sixScreens(): Promise<{ name: string; dir: string; refs: string[] }> {
  const name = `flow-${++counter}`;
  const dir = join(root, 'projetos', name);
  ok(await mcp.call('create_project', { path: `projetos/${name}`, name }));
  const proposed = await propose(
    mcp,
    name,
    SIZES.map(([width, height], i) => ({
      op: 'add_container',
      as: `$s${i}`,
      name: `Screen ${i + 1}`,
      width,
      height,
      background: '#ffffff',
    })),
  );
  acceptAllAndApply(dir, proposed.proposal.id);
  const refs = proposed.created.filter((c) => c.kind === 'container').map((c) => c.ref!);
  return { name, dir, refs };
}

const plan = async (project: string, operations: unknown[]) =>
  ok(await mcp.call<Plan>('plan_changes', { project, operations }));

describe('arrange_containers', () => {
  it('plans the grid: the screens in the order given, 3 columns, nothing applied', async () => {
    const { name, dir, refs } = await sixScreens();
    const before = readProject(dir);
    const result = await plan(name, [
      { op: 'arrange_containers', containers: refs, columns: 3, gap: 50 },
    ]);
    expect(result.errors).toBeUndefined();
    expect(result.valid).toBe(true);
    expect(result.summary[0]).toBe('0. Arrange 6 container(s) in 3 column(s), gap 50');
    // Only the containers that change place count as updated (the first keeps its corner).
    expect(result.changes.containers!.updated).toBeGreaterThan(0);
    expect(result.changes.containers!.created).toBe(0);
    expect(readProject(dir)).toEqual(before);
  });

  it('proposes the moves and the review sees one update per container that moved', async () => {
    const { name, dir, refs } = await sixScreens();
    const first = readProject(dir).containers[0]!.placement;
    const proposed = await propose(mcp, name, [
      {
        op: 'arrange_containers',
        containers: [refs[5]!, refs[4]!, refs[3]!, refs[2]!, refs[1]!, refs[0]!],
        columns: 2,
        gap: 10,
        origin: { x: first.x, y: first.y + 5000 },
      },
    ]);
    const updates = readProposal(dir, proposed.proposal.id).changes.filter(
      (c) => c.entity === 'image' && c.kind === 'update',
    );
    expect(updates).toHaveLength(6);
    const saved = acceptAllAndApply(dir, proposed.proposal.id);
    const byName = new Map(saved.containers.map((c) => [c.name, c.placement]));
    // Last screen first: Screen 6 (80×120) and Screen 5 (150×40) share the first row.
    expect(byName.get('Screen 6')).toMatchObject({ x: first.x, y: first.y + 5000 });
    expect(byName.get('Screen 5')!.x).toBeGreaterThan(byName.get('Screen 6')!.x);
  });

  it('a repeated container is invalid-arguments', async () => {
    const { name, refs } = await sixScreens();
    const result = await plan(name, [
      { op: 'arrange_containers', containers: [refs[0], refs[0]], columns: 2 },
    ]);
    expect(result.valid).toBe(false);
    expect(result.errors![0]).toMatchObject({
      op: 'arrange_containers',
      code: 'invalid-arguments',
    });
  });

  it('a container of another page is invalid-arguments', async () => {
    const { name, refs } = await sixScreens();
    const result = await plan(name, [
      { op: 'add_page', as: '$p2', name: 'Second' },
      {
        op: 'add_container',
        as: '$z',
        width: 10,
        height: 10,
        background: '#ffffff',
        page: '$p2',
      },
      { op: 'arrange_containers', containers: [refs[0], '$z'], columns: 2 },
    ]);
    expect(result.valid).toBe(false);
    expect(result.errors![0]).toMatchObject({ index: 2, code: 'invalid-arguments' });
  });

  it('a locked container is refused as update_container refuses it', async () => {
    const { name, refs } = await sixScreens();
    const result = await plan(name, [
      { op: 'update_container', container: refs[1], locked: true },
      { op: 'arrange_containers', containers: [refs[0], refs[1]], columns: 2 },
    ]);
    expect(result.valid).toBe(false);
    expect(result.errors![0]).toMatchObject({ index: 1, code: 'locked' });
  });
});
