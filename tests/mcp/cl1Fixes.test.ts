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

// Fix phase CL1 of #4002: the pending defects of the tester round (P1 to P6), each seen failing before the fix. They
// run over the flow24 fixture's first screens with the Material 3 library, through one in-memory server.

const LIBRARY = join(__dirname, '../../libraries/material3-compose');
const FLOW = JSON.parse(
  readFileSync(join(__dirname, 'fixtures/flow24.json'), 'utf8'),
) as Record<string, unknown>[];

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let root: string;
let mcp: Connection;

const apply = () => ({
  op: 'apply_specialization',
  file: join(root, 'material3-compose'),
});
/** A column with a button whose label carries `glyph` (no font draws it) and `n` texts in `color`. */
const probe = (container: string, glyph: string, n = 0, color = 'onSurface') => ({
  op: 'create_tree',
  container,
  at: { x: 0, y: 700 },
  tree: {
    type: 'material3-compose/column',
    children: [
      { type: 'material3-compose/button', values: { contentText: `Up ${glyph}` } },
      ...Array.from({ length: n }, () => ({
        type: 'material3-compose/text',
        values: { text: 'Same', color },
      })),
    ],
  },
});
const part1 = (...extra: unknown[]) => [apply(), ...FLOW.slice(0, 6), ...extra];

async function call(name: string, args: Record<string, unknown>): Promise<Doc> {
  const { data } = await mcp.call<Doc>(name, args);
  return data;
}

async function render(args: Record<string, unknown>): Promise<Doc> {
  const result = await mcp.client.callTool({ name: 'render_container', arguments: args });
  const text = (result.content as { type: string; text?: string }[]).find(
    (c) => c.type === 'text',
  );
  return JSON.parse(text!.text!) as Doc;
}

const glyphs = (answer: Doc) =>
  (answer.warnings as Doc[]).filter((w) => w.code === 'missing-glyph');

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-cl1-'));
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

describe('fix phase CL1 of #4002', () => {
  it('P1: a missing-glyph belongs to the call that produced it', async () => {
    const first = await call('plan_changes', {
      project: 'flow',
      operations: part1(probe('$s0', '▲')),
    });
    expect(glyphs(first)).toHaveLength(1);
    expect(glyphs(first)[0]).toMatchObject({ char: '▲', op: 7 });
    const later = await call('plan_changes', { project: 'flow', operations: part1() });
    expect(glyphs(later)).toEqual([]);
  }, 120_000);

  it('P2: the node of a glyph warning is the child that carries the glyph, not the last one touched', async () => {
    const answer = await call('plan_changes', {
      project: 'flow',
      operations: part1({
        ...probe('$s0', '●'),
        tree: {
          type: 'material3-compose/column',
          children: [
            { type: 'material3-compose/text', values: { text: 'Plain one' } },
            { type: 'material3-compose/button', values: { contentText: 'Up ●' } },
            { type: 'material3-compose/text', values: { text: 'Plain two' } },
          ],
        },
      }),
    });
    expect(glyphs(answer)[0]).toMatchObject({ char: '●', node: 'tree.children[1]' });
  }, 120_000);

  it('P3: render_container over a batch says a missing glyph once', async () => {
    const answer = await render({
      project: 'flow',
      ref: '$s0',
      operations: part1(probe('$s0', '◇')),
    });
    const parts = String(answer.warning).split('; ');
    expect(parts.filter((w) => w.startsWith('missing-glyph:'))).toHaveLength(1);
  }, 120_000);

  it('P4: audit_container and the batch design agree on a finding that only fails in dark mode', async () => {
    // `scrim` is dark on the light screen and on the dark one.
    const operations = part1(probe('$s0', 'a', 3, 'scrim'));
    const planned = await call('plan_changes', { project: 'flow', operations });
    const proposed = await call('propose_changes', {
      project: 'flow',
      title: 'P4',
      operations,
    });
    const audit = await call('audit_container', {
      project: 'flow',
      ref: proposed.aliases['$s0'].ref,
      proposal: proposed.proposal.ref,
    });
    expect(audit.counts.checks['contrast-low']).toBe(3);
    expect(planned.design.must).toBe(audit.counts.must);
    expect(proposed.design.must).toBe(audit.counts.must);
  }, 120_000);

  it('P5: plan_changes without proposal refuses a container that exists only in an open proposal', async () => {
    const proposed = await call('propose_changes', {
      project: 'flow',
      title: 'P5',
      operations: part1(),
    });
    const [s0, s1] = [proposed.aliases['$s0'].ref, proposed.aliases['$s1'].ref];
    const arrange = { op: 'arrange_containers', containers: [s0, s1], columns: 2 };
    const without = await call('plan_changes', {
      project: 'flow',
      operations: [arrange],
    });
    expect(without.valid).toBe(false);
    expect(without.errors[0]).toMatchObject({ code: 'not-found' });
    expect(without.errors[0].message).toContain(s0);
    const over = await call('plan_changes', {
      project: 'flow',
      proposal: proposed.proposal.ref,
      operations: [arrange],
    });
    expect(over.valid).toBe(true);
  }, 120_000);

  it('P6: a proposal glyph is on the container that lacks it only when the drawing finds it there', async () => {
    const proposed = await call('propose_changes', {
      project: 'flow',
      title: 'P6',
      operations: part1(probe('$s0', '◆')),
    });
    const [s0, s1] = [proposed.aliases['$s0'].ref, proposed.aliases['$s1'].ref];
    const answer = await render({
      project: 'flow',
      refs: [s1, s0],
      proposal: proposed.proposal.ref,
    });
    const byRef = new Map((answer.containers as Doc[]).map((c) => [c.ref, c.warnings]));
    expect(byRef.get(s1)).toEqual([]);
    expect(byRef.get(s0)).toEqual([expect.stringContaining('missing-glyph')]);
  }, 120_000);
});
