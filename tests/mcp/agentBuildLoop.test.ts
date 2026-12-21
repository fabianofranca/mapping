import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serialize } from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { serveRoots } from './createTreeSupport';
import type { Connection } from './workspace';

// The agent build loop, whole (stage #4002, epic/agent-build-loop, INT): the order an agent follows on the 24-screen
// flow, through one in-memory server: `get_operations`, a compact `plan_changes`, a `propose_changes` of the first
// part that brings the library package, a `revise_proposal` of the next part (it reads the package from the proposal
// folder) with `arrange_containers`, then `get_flow`, `render_page` and `render_container` with `refs` over the
// proposal. Each step uses what the one before left, so the `it`s run in order and share `state`.
//
// The flow24 fixture applies its library through the project, so here the project starts blank and the first part
// applies the package with `apply_specialization` (the only way a proposal brings a library).

const LIBRARY = join(__dirname, '../../libraries/material3-compose');
const FLOW = JSON.parse(
  readFileSync(join(__dirname, 'fixtures/flow24.json'), 'utf8'),
) as Record<string, unknown>[];
const BUTTON = 'material3-compose/button';

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Located {
  code: string;
  op?: number;
  node?: string;
}

let root: string;
let mcp: Connection;
const state: { proposal: string; s0: string; s1: string; go0: string } = {
  proposal: '',
  s0: '',
  s1: '',
  go0: '',
};

/**
 * A column with a button whose glyph no font draws: a located `missing-glyph` warning (`op` and `node`). Each answer
 * uses its own glyph on purpose: a glyph an earlier call of the same server reported comes back in the next answers too, without
 * its `op` and `node` (a stale-warning bug in the product, reported apart), and a repeated glyph loses its place.
 */
const probe = (container: string, glyph: string) => ({
  op: 'create_tree',
  container,
  at: { x: 0, y: 700 },
  tree: {
    type: 'material3-compose/column',
    children: [
      { type: BUTTON, values: { contentText: `Up ${glyph}` } },
      // Three texts in the surface color on a white screen: the same contrast finding on each, which the batch groups.
      ...[1, 2, 3].map(() => ({
        type: 'material3-compose/text',
        values: { text: 'Same as the background', color: 'surface' },
      })),
    ],
  },
});

const apply = () => ({
  op: 'apply_specialization',
  file: join(root, 'material3-compose'),
});
/** Part 1: the library, the four pages and two screens (the first with its tree) and the probe. */
const part1 = (glyph: string) => [apply(), ...FLOW.slice(0, 6), probe('$s0', glyph)];

async function call(name: string, args: Record<string, unknown>): Promise<Doc> {
  const { data, isError } = await mcp.call<Doc>(name, args);
  expect(isError, JSON.stringify(data)).toBe(false);
  return data;
}

/** Every batch answer: warnings with their place and the design findings with equal ones grouped. */
function expectLocatedAnswer(answer: Doc, probeOp: number, glyph: string): void {
  const warnings = answer.warnings as (Located & { char?: string })[];
  const found = warnings.find((w) => w.code === 'missing-glyph' && w.char === glyph);
  expect(found, JSON.stringify(warnings)).toMatchObject({
    op: probeOp,
    node: expect.stringMatching(/^tree\.children\[\d\]$/),
  });
  expect(answer.design).toBeDefined();
  const grouped = (answer.design.items as Doc[]).find((i) => i.count > 1)!;
  expect(grouped, JSON.stringify(answer.design.items)).toBeDefined();
  // Equal findings of one screen are one item with every marking, each with its op and node.
  expect(grouped.markings.length).toBeGreaterThanOrEqual(2);
  expect(grouped.count).toBe(grouped.markings.length);
  for (const m of grouped.markings as Doc[]) {
    expect(m.op).toBeTypeOf('number');
    expect(m.node).toMatch(/^tree\.children\[/);
  }
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-build-loop-'));
  const dir = join(root, 'flow');
  mkdirSync(join(dir, 'images'), { recursive: true });
  cpSync(LIBRARY, join(root, 'material3-compose'), { recursive: true });
  const blank = projectWithLayer({
    name: 'Flow',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'Free',
      color: '#D32F2F',
    },
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(blank));
  mcp = await serveRoots([root], [], false);
}, 60_000);

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

describe('the agent build loop on the flow24 fixture', () => {
  it('1. get_operations gives the shape of each operation on demand', async () => {
    const list = await call('get_operations', {});
    const names = (list.operations as { op: string }[]).map((o) => o.op);
    expect(names).toEqual(expect.arrayContaining(['create_tree', 'arrange_containers']));
    const one = await call('get_operations', { ops: ['arrange_containers'] });
    expect(Object.keys(one.schemas)).toEqual(['arrange_containers']);
    expect(JSON.stringify(one.schemas.arrange_containers)).toContain('columns');
  });

  it('2. plan_changes answers compact: aliases, notices as a count, no created', async () => {
    const plan = await call('plan_changes', { project: 'flow', operations: part1('▲') });
    expect(plan.valid, JSON.stringify(plan.errors)).toBe(true);
    expect(plan.created).toBeUndefined();
    expect(plan.notices).toEqual({ new: expect.any(Number) });
    expect(plan.aliases['$go0']).toMatchObject({ op: 5, node: expect.any(String) });
    expect(plan.aliases['$s1'].ref).toMatch(/^mapping:\/\/flow\/i\//);
    expect(plan.omitted.map((o: { part: string }) => o.part)).toContain('created');
    expectLocatedAnswer(plan, 7, '▲');
  });

  it('3. propose_changes of a part that brings a library', async () => {
    const proposed = await call('propose_changes', {
      project: 'flow',
      title: 'Part 1',
      operations: part1('▼'),
    });
    expect(proposed.proposed).toBe(true);
    expect(proposed.created).toBeUndefined();
    expect(proposed.changes.specializations.created).toBe(1);
    expectLocatedAnswer(proposed, 7, '▼');
    state.proposal = proposed.proposal.ref;
    state.s0 = proposed.aliases['$s0'].ref;
    state.s1 = proposed.aliases['$s1'].ref;
    state.go0 = proposed.aliases['$go0'].ref;
  });

  it('4 and 5. revise_proposal adds the next part with the package read from the proposal folder, and arranges the containers', async () => {
    const operations = [
      { ...FLOW[6], container: state.s1 }, // the second screen's tree: package types need the proposal's library
      FLOW[7], // the third screen
      FLOW[8],
      probe('$s2', '◆'),
      { op: 'create_arrow', from: state.go0, to: '$back1', style: 'elbow' },
      {
        op: 'arrange_containers',
        containers: [state.s0, state.s1, '$s2'],
        columns: 2,
        gap: 100,
      },
    ];
    const revised = await call('revise_proposal', { ref: state.proposal, operations });
    expect(revised.revised, JSON.stringify(revised.errors ?? revised)).toBe(true);
    expect(revised.created).toBeUndefined();
    expect(revised.aliases['$s2'].ref).toMatch(/^mapping:\/\/flow\/i\//);
    expectLocatedAnswer(revised, 3, '◆');
  });

  it('6. get_flow gives nodes and edges and render_page an image', async () => {
    const flow = await call('get_flow', {
      project: 'flow',
      page: 'Page 1',
      proposal: state.proposal,
    });
    const page = flow.pages[0];
    const screens = page.nodes.filter((n: Doc) => n.kind === 'container');
    expect(screens.map((n: Doc) => n.name)).toEqual(['Screen 1', 'Screen 2', 'Screen 3']);
    expect(page.edges).toHaveLength(1);
    expect(page.edges[0].from.container.ref).toBe(state.s0);
    expect(page.edges[0].to.container.ref).toBe(state.s1);
    // `arrange_containers` put the third screen in the second row, under the first (one column, then the gap of 100).
    const at = (ref: string) => screens.find((n: Doc) => n.ref === ref).rect;
    expect(at(state.s1).x - at(state.s0).x).toBe(at(state.s0).width + 100);
    expect(at(screens[2].ref).y).toBeGreaterThan(at(state.s0).y);
    const result = await mcp.client.callTool({
      name: 'render_page',
      arguments: { project: 'flow', page: 'Page 1', proposal: state.proposal },
    });
    const content = result.content as { type: string; data?: string }[];
    expect(result.isError).not.toBe(true);
    expect(content.filter((c) => c.type === 'image')).toHaveLength(1);
  });

  it('7. render_container with refs draws one image per container, in order', async () => {
    const refs = [state.s1, state.s0];
    const result = await mcp.client.callTool({
      name: 'render_container',
      arguments: { project: 'flow', refs, proposal: state.proposal },
    });
    const content = result.content as { type: string; text?: string; data?: string }[];
    expect(result.isError).not.toBe(true);
    const images = content.filter((c) => c.type === 'image');
    expect(images).toHaveLength(2);
    const text = JSON.parse(content.find((c) => c.type === 'text')!.text!) as Doc;
    expect((text.containers as Doc[]).map((c) => c.ref)).toEqual(refs);
    expect(images[0]!.data).not.toBe(images[1]!.data);
  });
});
