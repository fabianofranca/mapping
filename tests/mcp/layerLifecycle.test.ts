import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptAllAndApply,
  ok,
  propose,
  readProject,
  readProposal,
  type Proposed,
} from './proposalSupport';
import { encodePng, quadrants } from './images';
import { connect, createWorkspace, type Connection, type Workspace } from './workspace';

// Stage #3180 (decisions 2, 21, 22 and 26): through the MCP a free layer exists only with an annotation, the
// batch drops the ones it leaves empty (once, at its end) and the order cannot be changed.

interface Plan {
  valid: boolean;
  errors?: { index: number; op: string; code: string; message: string }[];
  summary: string[];
  changes: Record<string, { created: number; updated: number; deleted: number }>;
  created: { op: number; alias?: string; kind: string; ref?: string; id?: string }[];
  warnings?: { code: string; op?: number; message: string }[];
}

let ws: Workspace;
let mcp: Connection;
const PROJECT = 'ciclo';
const dir = () => ws.projectDir(PROJECT);

beforeAll(async () => {
  ws = createWorkspace();
  mkdirSync(join(ws.root, 'fontes'), { recursive: true });
  writeFileSync(
    join(ws.root, 'fontes', 'tela.png'),
    await encodePng(quadrants(100, 100)),
  );
  mcp = await connect([ws.root]);
  ok(await mcp.call('create_project', { path: PROJECT, name: 'Ciclo', notes: false }));
});

afterAll(async () => {
  await mcp?.close();
});

const plan = async (operations: unknown[]) =>
  ok(await mcp.call<Plan>('plan_changes', { project: PROJECT, operations }));

const SCREEN = [
  { op: 'add_container', as: '$tela', file: 'fontes/tela.png' },
  {
    op: 'create_marking',
    as: '$m',
    container: '$tela',
    name: 'Caixa',
    rect: { x: 0, y: 0, width: 8, height: 8 },
  },
];

describe('create_layer at the end of the batch', () => {
  it('a layer created with no annotation warns and is not in the result', async () => {
    const result = await plan([{ op: 'create_layer', name: 'Solo' }]);
    expect(result.valid).toBe(true);
    expect(result.warnings?.map((w) => w.code)).toContain('layer-without-annotation');
    expect(
      result.warnings?.find((w) => w.code === 'layer-without-annotation')?.message,
    ).toContain('Solo');
    expect(result.changes.layers).toEqual({ created: 0, updated: 0, deleted: 0 });
    expect(result.created.filter((c) => c.kind === 'layer')).toEqual([]);
    // The summary does not announce a layer that is not created, and the warning does not blame a missing call.
    expect(result.summary.join('\n')).not.toContain('Solo');
    expect(
      result.warnings?.find((w) => w.code === 'layer-without-annotation')?.message,
    ).toContain('left with no annotation');
  });

  it('the layer and its annotation, cited by alias, are both created', async () => {
    const result = await plan([
      ...SCREEN,
      { op: 'create_layer', as: '$duo', name: 'Duo' },
      { op: 'create_annotation', marking: '$m', layer: '$duo', name: 'Nota' },
    ]);
    expect(result.warnings?.map((w) => w.code) ?? []).not.toContain(
      'layer-without-annotation',
    );
    expect(result.changes.layers?.created).toBe(1);
    expect(result.changes.annotations?.created).toBe(1);
  });

  it('propose_changes carries both creations', async () => {
    const proposed: Proposed = await propose(mcp, PROJECT, [
      ...SCREEN,
      { op: 'create_layer', as: '$duo', name: 'Duo' },
      { op: 'create_annotation', marking: '$m', layer: '$duo', name: 'Nota' },
    ]);
    const entities = readProposal(dir(), proposed.proposal.id).changes.map(
      (c) => c.entity,
    );
    expect(entities).toContain('layer');
    expect(entities).toContain('annotation');
    acceptAllAndApply(dir(), proposed.proposal.id);
    expect(readProject(dir()).layers.map((l) => l.name)).toEqual(['Duo']);
  });
});

describe('a free layer emptied by the batch', () => {
  it('deleting its last annotation carries the removal of the layer', async () => {
    const project = readProject(dir());
    const annotation = project.annotations[0]!;
    const result = await plan([{ op: 'delete_annotation', annotation: annotation.id }]);
    expect(result.valid, JSON.stringify(result.errors)).toBe(true);
    expect(result.changes.annotations?.deleted).toBe(1);
    expect(result.changes.layers?.deleted).toBe(1);
  });
});

describe('move_layer', () => {
  it('is accepted, warns and changes no order', async () => {
    const result = await plan([
      { op: 'create_layer', as: '$a', name: 'Extra' },
      {
        op: 'create_annotation',
        marking: readProject(dir()).markings[0]!.id,
        layer: '$a',
        name: 'x',
      },
      { op: 'move_layer', layer: 'Duo', index: 1 },
      { op: 'move_layer', layer: '$a', index: 0 },
    ]);
    expect(result.valid, JSON.stringify(result.errors)).toBe(true);
    expect(result.warnings?.filter((w) => w.op === 2 || w.op === 3).length).toBe(2);
    expect(result.changes.layers).toEqual({ created: 1, updated: 0, deleted: 0 });
  });
});

describe('delete_layer', () => {
  it('removes the annotations and the layer', async () => {
    const result = await plan([{ op: 'delete_layer', layer: 'Duo' }]);
    expect(result.valid, JSON.stringify(result.errors)).toBe(true);
    expect(result.changes.layers?.deleted).toBe(1);
    expect(result.changes.annotations?.deleted).toBe(1);
  });
});
