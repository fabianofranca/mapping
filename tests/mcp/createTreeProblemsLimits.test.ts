import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import { SCREEN_LIBRARIES } from '../support/screenLibraries';
import {
  ADD_CONTAINER,
  CONTAINER,
  PROJECT,
  containers,
  kitOf,
  libraryWorkspace,
  markingEntries,
  plan,
  tree_,
  wideTree,
  type TreePlan,
  type Served,
} from './createTreeSupport';
import { ok, propose } from './proposalSupport';

// The limits of the whole batch of the `create_tree` operation (stage #3600, phase IT2; decision 10), split off
// `createTreeProblems.test.ts` (stage #4717, phase A2).

describe('create_tree limits of the whole batch', () => {
  const lib = SCREEN_LIBRARIES[0]!;
  const kit = kitOf(lib);
  let ws: Served;

  beforeAll(async () => {
    ws = await libraryWorkspace([lib]);
  }, 60_000);

  afterAll(async () => {
    await ws?.close();
  });

  const trees = (n: number, nodes: number) =>
    Array.from({ length: n }, (_, i) => tree_(`$c${i}`, wideTree(kit, nodes)));

  it('plan_changes takes 5,000 nodes in five trees', async () => {
    const reply = await plan(ws.mcp, [...containers(5), ...trees(5, 1000)]);
    expect(reply.errors).toBeUndefined();
    expect(reply.valid).toBe(true);
    expect(markingEntries(reply)).toHaveLength(5000);
  }, 300_000);

  it('5,001 nodes is an error on the operation that goes over', async () => {
    const reply = await plan(ws.mcp, [
      ...containers(6),
      ...trees(5, 1000),
      tree_('$c5', { type: kit.leaf }),
    ]);
    expect(reply.valid).toBe(false);
    expect(reply.errors).toHaveLength(1);
    expect(reply.errors![0]).toMatchObject({
      index: 11,
      op: 'create_tree',
      code: 'invalid-arguments',
    });
    expect(reply.errors![0]!.node).toBeUndefined();
    expect(reply.errors![0]!.message).toMatch(/5,?000/);
  }, 300_000);

  it('a valid plan whose trees add up to more than 1,000 nodes has a hint to split them', async () => {
    const reply = await plan(ws.mcp, [...containers(2), ...trees(2, 600)]);
    expect(reply.errors).toBeUndefined();
    expect(reply.valid).toBe(true);
    expect(reply.hint).toContain('1,000');
    expect(reply.hint).toContain('split');
    expect(reply.hint).toContain('propose_changes');
  }, 120_000);

  it('a tree that fails does not use up the batch budget of the next one', async () => {
    const wide = wideTree(kit, 600);
    const broken: IntentNode = {
      ...wide,
      children: [...wide.children!.slice(1), { type: `${lib.id}/nope` }],
    };
    const reply = ok(
      await ws.mcp.call<TreePlan>('propose_changes', {
        project: PROJECT,
        title: 'One bad tree',
        operations: [
          ...containers(2),
          tree_('$c0', broken),
          tree_('$c1', wideTree(kit, 600)),
        ],
      }),
    );
    expect(reply.valid).toBe(false);
    // Only the broken tree is an error: the second one is within the 1,000 nodes of the trees that were created.
    expect(reply.errors!.map((e) => [e.index, e.code])).toEqual([[2, 'unknown-type']]);
  }, 120_000);

  it('propose_changes takes 1,000 nodes in all: two trees of 600 are an error on the second', async () => {
    const reply = ok(
      await ws.mcp.call<TreePlan>('propose_changes', {
        project: PROJECT,
        title: 'Too big',
        operations: [...containers(2), ...trees(2, 600)],
      }),
    );
    expect(reply.valid).toBe(false);
    expect(reply.errors).toHaveLength(1);
    expect(reply.errors![0]).toMatchObject({
      index: 3,
      op: 'create_tree',
      code: 'invalid-arguments',
    });
    expect(reply.errors![0]!.message).toMatch(/1,?000/);
    expect(reply).not.toHaveProperty('proposal');
  }, 120_000);

  it('revise_proposal has the same limit', async () => {
    const seeded = await propose(ws.mcp, PROJECT, [
      { ...ADD_CONTAINER, name: 'Seed frame' },
    ]);
    const revised = ok(
      await ws.mcp.call<{ revised: boolean; errors?: { index: number; code: string }[] }>(
        'revise_proposal',
        {
          project: PROJECT,
          ref: seeded.proposal.ref,
          operations: [
            tree_(CONTAINER, wideTree(kit, 600)),
            tree_(CONTAINER, wideTree(kit, 600)),
          ],
        },
      ),
    );
    expect(revised.revised).toBe(false);
    expect(revised.errors).toHaveLength(1);
    expect(revised.errors![0]).toMatchObject({ index: 1, code: 'invalid-arguments' });
  }, 120_000);
});
