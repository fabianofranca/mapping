import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptAllAndApply,
  ok,
  propose,
  readProject,
  readProposal,
} from './proposalSupport';
import { encodePng, quadrants } from './images';
import { connect, createWorkspace, type Connection, type Workspace } from './workspace';

// Stage #5127, LM2 (decision 23): `icon` on `create_layer` and `update_layer` (`{ spec, name }`, `{ pack, name }`,
// `null` clears), the error `unknown-icon`, `spec-layer` on a specialization layer, and the layers' `icon` in the
// read tools. A project with the LM1 fixture library applied and an icon pack.

interface Plan {
  valid: boolean;
  errors?: { index: number; op: string; code: string; message: string }[];
  changes: Record<string, { created: number; updated: number; deleted: number }>;
}
interface LayerRow {
  id: string;
  name: string;
  icon: { spec?: string; pack?: string; name: string } | null;
}

let ws: Workspace;
let mcp: Connection;
const PROJECT = 'icones';
const dir = () => ws.projectDir(PROJECT);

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
const note = (layer: string) => ({
  op: 'create_annotation',
  marking: '$m',
  layer,
  name: 'Nota',
});

beforeAll(async () => {
  ws = createWorkspace();
  mkdirSync(join(ws.root, 'fontes'), { recursive: true });
  writeFileSync(
    join(ws.root, 'fontes', 'tela.png'),
    await encodePng(quadrants(100, 100)),
  );
  cpSync('tests/fixtures/layer-markers', join(ws.root, 'marcadores'), {
    recursive: true,
  });
  mkdirSync(join(ws.root, 'sets'), { recursive: true });
  writeFileSync(
    join(ws.root, 'sets', 'brand.json'),
    JSON.stringify({
      format: 'mapping-icons',
      formatVersion: 4,
      viewBox: [24, 24],
      icons: { home: { paths: [{ d: 'M0 0h24v24H0z', fill: true }] } },
    }),
  );
  mcp = await connect([ws.root]);
  ok(await mcp.call('create_project', { path: PROJECT, name: 'Icones', notes: false }));
  const setup = await propose(mcp, PROJECT, [
    { op: 'apply_specialization', file: 'marcadores' },
    { op: 'create_icon_pack', id: 'brand', name: 'Brand', file: 'sets/brand.json' },
  ]);
  expect(setup.valid, JSON.stringify(setup.errors)).toBe(true);
  acceptAllAndApply(dir(), setup.proposal.id);
  // The pack's file waits in the proposal until the app moves it next to the project (as the session does).
  mkdirSync(join(dir(), 'icons'), { recursive: true });
  cpSync(join(ws.root, 'sets', 'brand.json'), join(dir(), 'icons', 'brand.json'));
  cpSync(join(ws.root, 'marcadores'), join(dir(), 'specs', 'marcadores'), {
    recursive: true,
    force: false,
  });
}, 60_000);

afterAll(async () => {
  await mcp?.close();
});

const plan = async (operations: unknown[]) =>
  ok(await mcp.call<Plan>('plan_changes', { project: PROJECT, operations }));

describe('create_layer with icon', () => {
  it('creates the layer with a spec icon and with a pack icon, in plan and in a proposal', async () => {
    const operations = [
      ...SCREEN,
      {
        op: 'create_layer',
        as: '$a',
        name: 'Alpha',
        icon: { spec: 'marcadores', name: 'bolt' },
      },
      note('$a'),
      {
        op: 'create_layer',
        as: '$b',
        name: 'Beta',
        icon: { pack: 'brand', name: 'home' },
      },
      note('$b'),
    ];
    const result = await plan(operations);
    expect(result.valid, JSON.stringify(result.errors)).toBe(true);
    expect(result.changes.layers?.created).toBe(2);
    const proposed = await propose(mcp, PROJECT, operations);
    const file = readProposal(dir(), proposed.proposal.id);
    expect(file.formatVersion).toBeGreaterThanOrEqual(22);
    acceptAllAndApply(dir(), proposed.proposal.id);
    const layers = readProject(dir()).layers;
    expect(layers.find((l) => l.name === 'Alpha')?.icon).toEqual({
      spec: 'marcadores',
      name: 'bolt',
    });
    expect(layers.find((l) => l.name === 'Beta')?.icon).toEqual({
      pack: 'brand',
      name: 'home',
    });
  });
});

describe('update_layer with icon', () => {
  it('changes the icon and clears it with null', async () => {
    const alpha = readProject(dir()).layers.find((l) => l.name === 'Alpha')!;
    const change = await plan([
      { op: 'update_layer', layer: alpha.id, icon: { spec: 'marcadores', name: 'star' } },
    ]);
    expect(change.valid, JSON.stringify(change.errors)).toBe(true);
    expect(change.changes.layers?.updated).toBe(1);
    const proposed = await propose(mcp, PROJECT, [
      { op: 'update_layer', layer: alpha.id, icon: { spec: 'marcadores', name: 'star' } },
    ]);
    acceptAllAndApply(dir(), proposed.proposal.id);
    expect(readProject(dir()).layers.find((l) => l.id === alpha.id)?.icon).toEqual({
      spec: 'marcadores',
      name: 'star',
    });

    const clear = await propose(mcp, PROJECT, [
      { op: 'update_layer', layer: alpha.id, icon: null },
    ]);
    acceptAllAndApply(dir(), clear.proposal.id);
    expect('icon' in readProject(dir()).layers.find((l) => l.id === alpha.id)!).toBe(
      false,
    );
  });
});

describe('unknown-icon and spec-layer', () => {
  const bad: [string, unknown][] = [
    ['an unknown spec', { spec: 'nope', name: 'bolt' }],
    ['an unknown pack', { pack: 'nope', name: 'home' }],
    ['an unknown name in a spec', { spec: 'marcadores', name: 'nope' }],
    ['an unknown name in a pack', { pack: 'brand', name: 'nope' }],
  ];
  it.each(bad)('%s is unknown-icon and nothing is written', async (_label, icon) => {
    const before = JSON.stringify(readProject(dir()).layers);
    const result = await plan([
      ...SCREEN,
      { op: 'create_layer', as: '$x', name: 'Gamma', icon },
      note('$x'),
    ]);
    expect(result.valid).toBe(false);
    expect(result.errors?.[0]?.code).toBe('unknown-icon');
    const failed = await mcp.call('propose_changes', {
      project: PROJECT,
      title: 'x',
      operations: [{ op: 'update_layer', layer: 'Alpha', icon }],
    });
    expect(JSON.stringify(failed.data)).toContain('unknown-icon');
    expect(JSON.stringify(readProject(dir()).layers)).toBe(before);
  });

  it('update_layer with icon on a specialization layer is spec-layer', async () => {
    const result = await plan([
      {
        op: 'update_layer',
        layer: 'marcadores/events',
        icon: { pack: 'brand', name: 'home' },
      },
    ]);
    expect(result.valid).toBe(false);
    expect(result.errors?.[0]?.code).toBe('spec-layer');
  });
});

describe('the layers in the read tools', () => {
  it('carry the effective icon, null when there is none', async () => {
    const project = ok(
      await mcp.call<{ layers: LayerRow[] }>('get_project', { project: PROJECT }),
    );
    const byName = (n: string) => project.layers.find((l) => l.name === n);
    expect(byName('Beta')?.icon).toEqual({ pack: 'brand', name: 'home' });
    expect(byName('Events')?.icon).toEqual({ spec: 'marcadores', name: 'bolt' });
    expect(byName('Actions')?.icon).toBeNull();
    expect(byName('Alpha')?.icon).toBeNull();
  });
});
