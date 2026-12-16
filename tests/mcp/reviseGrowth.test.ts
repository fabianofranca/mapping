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

// E3 (stage #4002, decision 36): the 1,000-node limit is per call, so an open proposal that brings a library grows past
// 1,000 nodes with a second `revise_proposal`, whose part links to items of the first (an arrow and a `variantOf`).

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

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-revise-growth-'));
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

describe('a proposal grown past 1,000 nodes with revise_proposal', () => {
  const tags = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      type: 'revise-package/tag',
      values: { label: `T${i}` },
    }));

  it('creates a second part that links to the first', async () => {
    const name = 'growth';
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
    // About 900 nodes in nine screens (a single container with that many nodes overflows the design audit's stack).
    const screens = Array.from({ length: 9 }, (_, i) => `$screen${i}`);
    const part = screens.flatMap((as, i): Operation[] => [
      { ...SCREEN, as },
      {
        op: 'create_tree',
        container: as,
        at: { x: 20, y: 20 },
        tree: {
          as: `$card${i}`,
          type: 'revise-package/card',
          values: { title: `Big ${i}` },
          children: tags(99).map((t) => ({ ...t, slot: 'content' })),
        },
      } as unknown as Operation,
    ]);
    const first = ok(
      await call('propose_changes', {
        project: name,
        title: 'Library',
        operations: [apply(), ...part],
      }),
    );
    const created = first.json.created as {
      kind: string;
      ref?: string;
      alias?: string;
    }[];
    const proposal = first.json.proposal.ref as string;
    const container = created.find((c) => c.kind === 'container')!.ref!;
    const card = created.find((c) => c.alias === '$card0')!.ref!;

    const second: Operation[] = [
      // 150 more nodes, one tree each (a tree with children over a proposal that brings a library is a known gap).
      ...tags(150).map(
        (tag, i) =>
          ({
            op: 'create_tree',
            container,
            at: { x: 20, y: 600 + i * 2 },
            tree: i === 0 ? { ...tag, as: '$card2' } : tag,
          }) as unknown as Operation,
      ),
      { op: 'create_arrow', from: card, to: '$card2' },
      { ...SCREEN, as: '$variant', variantOf: container } as Operation,
    ];
    const plan = ok(
      await call('plan_changes', { project: name, proposal, operations: second }),
    );
    expect(plan.json.valid, JSON.stringify(plan.json.errors)).toBe(true);
    const revised = ok(
      await call('revise_proposal', { project: name, ref: proposal, operations: second }),
    );
    expect(revised.json.revised, JSON.stringify(revised.json.errors)).toBe(true);
    // Both parts are in the proposal (a tree travels as its root's change, so the nodes are not counted here).
    const read = ok(await call('get_proposal', { project: name, ref: proposal }));
    const changes = read.json.changes as { entity: string }[];
    expect(changes.filter((c) => c.entity === 'marking').length).toBeGreaterThan(150);
    expect(changes.filter((c) => c.entity === 'image').length).toBe(10);
    const kinds = (revised.json.created as { kind: string }[]).map((c) => c.kind);
    expect(kinds).toContain('arrow');
    expect(kinds).toContain('container');
  }, 120_000);
});
