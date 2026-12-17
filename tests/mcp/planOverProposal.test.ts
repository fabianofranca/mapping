import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serialize } from '../../src/model';
import type { Operation } from '../../mcp/operations';
import { createServer } from '../../mcp/server';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { withFullDetail } from './workspace';

// E3 (stage #4002, decision 36): `plan_changes` takes `proposal` and plans over the proposal's whole proposed state,
// citing its items by their final references, as the preview arguments do.

const FIXTURE = 'tests/fixtures/revise-package';
const ROBOTO_500 = 'tests/fixtures/fonts/roboto-latin-500-normal.woff';

let base: string;
let client: Client;

interface Reply {
  readonly isError: boolean;
  readonly json: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function call(name: string, args: Record<string, unknown>): Promise<Reply> {
  const result = await client.callTool({ name, arguments: withFullDetail(name, args) });
  const content = result.content as { type: string; text?: string }[];
  return {
    isError: result.isError === true,
    json: JSON.parse(content.find((c) => c.type === 'text')?.text ?? '{}'),
  };
}

const ok = (reply: Reply) => {
  expect(reply.isError, JSON.stringify(reply.json)).toBe(false);
  return reply;
};

const SCREEN: Operation = {
  op: 'add_container',
  as: '$screen',
  width: 400,
  height: 240,
  background: '#FFFFFF',
};
const apply = (): Operation => ({
  op: 'apply_specialization',
  file: join(base, 'package'),
});
const CARD = {
  op: 'create_tree',
  container: '$screen',
  at: { x: 20, y: 20 },
  tree: { as: '$card', type: 'revise-package/card', values: { title: 'Card' } },
} as unknown as Operation;

/** A new project, a proposal that applies the package and creates the screen with one card. */
async function proposed(name: string) {
  const dir = join(base, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'mapping.json'),
    serialize(
      projectWithLayer({
        name: 'P',
        now: NOW,
        firstLayer: {
          id: 'cccccccc-0000-4000-8000-000000000001',
          name: 'L',
          color: '#D32F2F',
        },
      }),
    ),
  );
  const reply = ok(
    await call('propose_changes', {
      project: name,
      title: 'Library',
      operations: [apply(), SCREEN, CARD],
    }),
  );
  const created = reply.json.created as { kind: string; ref?: string; alias?: string }[];
  return {
    project: name,
    proposal: reply.json.proposal.ref as string,
    container: created.find((c) => c.kind === 'container')!.ref!,
    card: created.find((c) => c.alias === '$card')!.ref!,
  };
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-plan-over-'));
  const pkg = join(base, 'package');
  mkdirSync(join(pkg, 'fonts'), { recursive: true });
  cpSync(join(FIXTURE, 'components'), join(pkg, 'components'), { recursive: true });
  cpSync(
    join(FIXTURE, 'revise-package.spec.json'),
    join(pkg, 'revise-package.spec.json'),
  );
  cpSync(ROBOTO_500, join(pkg, 'fonts', 'Roboto-Medium.woff'));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

describe('plan_changes over an open proposal', () => {
  const OVER = (p: { container: string; card: string }): Operation[] => [
    {
      op: 'create_tree',
      container: p.container,
      at: { x: 20, y: 160 },
      tree: { as: '$tag', type: 'revise-package/tag', values: { label: 'Hi' } },
    } as unknown as Operation,
    { op: 'create_arrow', from: p.card, to: '$tag' },
  ];

  it('plans over the proposal and cites its items by their final references', async () => {
    const p = await proposed('over');
    const plan = ok(
      await call('plan_changes', {
        project: p.project,
        proposal: p.proposal,
        operations: OVER(p),
      }),
    );
    expect(plan.json.valid).toBe(true);
    expect(plan.json.errors).toBeUndefined();
    expect(plan.json.hint).toMatch(/revise_proposal/);
    expect(plan.json.hint).not.toMatch(/propose_changes/);
  });

  it('without `proposal` the same batch cannot cite the proposal items', async () => {
    const p = await proposed('without');
    const plan = await call('plan_changes', {
      project: p.project,
      operations: OVER(p),
    });
    expect(plan.isError || plan.json.valid === false).toBe(true);
  });

  it('a closed proposal is `not-open`', async () => {
    const p = await proposed('closed');
    ok(await call('withdraw_proposal', { project: p.project, ref: p.proposal }));
    const plan = await call('plan_changes', {
      project: p.project,
      proposal: p.proposal,
      operations: OVER(p),
    });
    expect(plan.isError).toBe(true);
    expect(JSON.stringify(plan.json)).toContain('not-open');
  });

  it('writes nothing', async () => {
    const p = await proposed('readonly');
    const before = await call('get_proposal', { project: p.project, ref: p.proposal });
    ok(
      await call('plan_changes', {
        project: p.project,
        proposal: p.proposal,
        operations: OVER(p),
      }),
    );
    const after = await call('get_proposal', { project: p.project, ref: p.proposal });
    expect(after.json).toEqual(before.json);
  });
});
