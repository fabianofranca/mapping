import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../support/screenLibraries';
import { treeSamples } from '../support/treeSamples';
import {
  ADD_CONTAINER,
  PROJECT,
  applyBatch,
  containers,
  kitOf,
  libraryWorkspace,
  markingOf,
  nodePaths,
  plan,
  preOrder,
  readProject,
  tree_,
  wideTree,
  chainTree,
  type Created,
  type Served,
} from './createTreeSupport';
import { acceptAllAndApply, propose } from './proposalSupport';

// `get_tree` (stage #3590, phase IT3; `docs/TREE-FORMAT.md`, "Reading a tree"): the way back of `create_tree`. It
// reads the trees of a container, of a materialized marking or of an observation marking as the entry that creates
// them again, says what a tree does not carry, reads a preview (a batch, a proposal or both) and round-trips.
// Run on both shared libraries.

interface Omitted {
  reason: string;
  ref: string;
  node?: string;
  keys?: string[];
}

interface Entry {
  root: string;
  container: string;
  at?: { x: number; y: number };
  inside?: string;
  nodes: number;
  tree: IntentNode;
  omitted: Omitted[];
  omittedMore?: number;
  refs?: Record<string, string>;
  warning?: string;
}

interface GetTree {
  container: string;
  trees: Entry[];
  warning?: string;
  alias?: string;
  provisional?: boolean;
  preview?: { proposal?: string; operations?: number; revision: number };
}

interface Failure {
  error: { code: string; message: string; hint?: string };
}

const refOf = (created: Created[], kind: string, index = 0): string =>
  created.filter((c) => c.kind === kind)[index]!.ref!;

describe.each(SCREEN_LIBRARIES)(
  'get_tree on the shared library $id',
  (lib: ScreenLibrary) => {
    const kit = kitOf(lib);
    const samples = treeSamples(lib);
    const trees: [string, IntentNode][] = [
      ['team', samples.team],
      ['deep', samples.deep],
      ...(samples.named === undefined
        ? []
        : ([['named', samples.named]] as [string, IntentNode][])),
    ];
    let ws: Served;
    /** The container (reference) and the root marking (reference) each sample was created in. */
    const made = new Map<string, { container: string; root: string }>();

    const call = async (args: Record<string, unknown>) =>
      ws.mcp.call<GetTree & Failure>('get_tree', { project: PROJECT, ...args });
    const read = async (args: Record<string, unknown>): Promise<GetTree> => {
      const result = await call(args);
      if (result.isError) throw new Error(JSON.stringify(result.data));
      return result.data;
    };

    beforeAll(async () => {
      ws = await libraryWorkspace([lib], {
        scratchFiles: {
          'ops.json': JSON.stringify([ADD_CONTAINER, tree_('$c', samples.team)]),
        },
      });
      const { created } = await applyBatch(ws, [
        ...containers(trees.length),
        ...trees.map(([, tree], i) => tree_(`$c${i}`, tree)),
      ]);
      trees.forEach(([name], i) => {
        const roots = created.filter((c) => c.kind === 'marking' && c.node === 'tree');
        made.set(name, {
          container: refOf(created, 'container', i),
          root: roots[i]!.ref!,
        });
      });
    }, 60_000);

    afterAll(async () => {
      await ws?.close();
    });

    it.each(trees)(
      'reads the %s sample as it was written, from its container',
      async (name, tree) => {
        const where = made.get(name)!;
        const result = await read({ ref: where.container });
        expect(result.container).toBe(where.container);
        expect(result.trees).toHaveLength(1);
        const [entry] = result.trees;
        expect(entry!.tree).toEqual(tree);
        expect(entry!.omitted).toEqual([]);
        expect(entry!.root).toBe(where.root);
        expect(entry!.container).toBe(where.container);
        expect(entry!.at).toEqual({ x: 0, y: 0 });
        expect(entry!.inside).toBeUndefined();
        expect(entry!.nodes).toBe(preOrder(tree).length);
        expect(entry!.refs).toBeUndefined();
        expect(result.warning).toBeUndefined();
      },
    );

    it('reads the same tree from the marking of its root', async () => {
      const where = made.get('team')!;
      const result = await read({ ref: where.root });
      expect(result.container).toBe(where.container);
      expect(result.trees.map((t) => t.tree)).toEqual([samples.team]);
    });

    it('reads a subtree from inside its parent, with `inside` and no `at`', async () => {
      const where = made.get('team')!;
      const { trees: all } = await read({ ref: where.container, refs: true });
      const paths = all[0]!.refs!;
      const child = paths['tree.children[1]']!;
      const result = await read({ ref: child });
      expect(result.trees).toHaveLength(1);
      expect(result.trees[0]!.root).toBe(child);
      expect(result.trees[0]!.inside).toBe(where.root);
      expect(result.trees[0]!.at).toBeUndefined();
      // A subtree read from inside its parent carries the slot it is in (the root's own slots are several).
      expect({ ...result.trees[0]!.tree, slot: undefined }).toEqual({
        ...samples.team.children![1],
        slot: undefined,
      });
    });

    it('with `refs: true` maps every node path to its marking', async () => {
      const where = made.get('deep')!;
      const result = await read({ ref: where.container, refs: true });
      const entry = result.trees[0]!;
      expect(Object.keys(entry.refs!)).toEqual(nodePaths(samples.deep));
      expect(entry.refs!['tree']).toBe(where.root);
      const project = readProject(ws.dir);
      for (const ref of Object.values(entry.refs!)) {
        expect(markingOf(project, ref).containerId).toBeTruthy();
      }
    });

    describe('nodeRefs', () => {
      const walkRefs = (node: IntentNode, path: string, out: Record<string, unknown>) => {
        out[path] = node.ref;
        node.children?.forEach((c, i) => walkRefs(c, `${path}.children[${i}]`, out));
        return out;
      };

      it('writes `ref` on every node, equal to the `refs` map', async () => {
        const where = made.get('team')!;
        const result = await read({
          ref: where.container,
          nodeRefs: true,
          refs: true,
        });
        const entry = result.trees[0]!;
        expect(walkRefs(entry.tree, 'tree', {})).toEqual(entry.refs);
        expect(entry.tree.ref).toBe(where.root);
      });

      it('alone leaves the `refs` map out and adds nothing else', async () => {
        const where = made.get('deep')!;
        const plain = (await read({ ref: where.container })).trees[0]!;
        const withNodeRefs = (await read({ ref: where.container, nodeRefs: true }))
          .trees[0]!;
        expect(withNodeRefs.refs).toBeUndefined();
        const paths = Object.keys(walkRefs(withNodeRefs.tree, 'tree', {}));
        expect(paths).toEqual(nodePaths(samples.deep));
        const strip = (n: IntentNode): IntentNode => {
          const { children, ...rest } = n;
          delete (rest as { ref?: string }).ref;
          return { ...rest, ...(children ? { children: children.map(strip) } : {}) };
        };
        expect(strip(withNodeRefs.tree)).toEqual(plain.tree);
      });

      it('is off by default and with `false`', async () => {
        const where = made.get('team')!;
        for (const args of [{}, { nodeRefs: false }]) {
          const entry = (await read({ ref: where.container, ...args })).trees[0]!;
          expect(entry.tree.ref).toBeUndefined();
        }
      });

      it('reads the refs of a preview too', async () => {
        const result = await read({
          ref: '$c',
          nodeRefs: true,
          operations: [ADD_CONTAINER, tree_('$c', samples.team)],
        });
        const refs = Object.values(walkRefs(result.trees[0]!.tree, 'tree', {}));
        expect(refs).toHaveLength(preOrder(samples.team).length);
        expect(refs.every((r) => typeof r === 'string')).toBe(true);
      });
    });

    it('lists the trees of a container in the order of the markings', async () => {
      // Two small roots in a taller container: a root laid over another goes inside it.
      const { created } = await applyBatch(ws, [
        { ...ADD_CONTAINER, height: 3000 },
        tree_('$c', { type: kit.stack, children: [{ type: kit.leaf }] }),
        {
          op: 'create_tree',
          container: '$c',
          at: { x: 0, y: 1500 },
          tree: { type: kit.stack, children: [{ type: kit.leaf }, { type: kit.leaf }] },
        },
      ]);
      const container = refOf(created, 'container');
      const result = await read({ ref: container });
      expect(result.trees.map((t) => t.nodes)).toEqual([2, 3]);
      expect(result.trees.map((t) => t.at?.y)).toEqual([0, 1500]);
    });

    describe('what a tree does not carry', () => {
      it('lists the properties and the other annotations a node has, with its node', async () => {
        const where = made.get('team')!;
        const { trees: all } = await read({ ref: where.container, refs: true });
        const target = all[0]!.refs!['tree.children[0]']!;
        await applyBatch(ws, [{ op: 'update_marking', marking: target, locked: true }]);
        const result = await read({ ref: where.container });
        expect(result.trees[0]!.omitted).toEqual([
          {
            reason: 'properties',
            ref: target,
            node: 'tree.children[0]',
            keys: ['locked'],
          },
        ]);
        // The node is still in the tree, without them.
        expect(result.trees[0]!.tree).toEqual(samples.team);
        await applyBatch(ws, [{ op: 'update_marking', marking: target, locked: false }]);
      });
    });

    describe('errors', () => {
      it('refuses a marking on the canvas with `canvas-marking`', async () => {
        const { created } = await applyBatch(ws, [
          {
            op: 'create_marking',
            as: '$cv',
            rect: { x: 90000, y: 90000, width: 100, height: 100 },
          },
        ]);
        const ref = refOf(created, 'marking');
        const result = await call({ ref });
        expect(result.isError).toBe(true);
        expect(result.data.error.code).toBe('canvas-marking');
      });

      it('refuses an arrow with `arrow`', async () => {
        const where = made.get('team')!;
        const { trees: all } = await read({ ref: where.container, refs: true });
        const refs = all[0]!.refs!;
        const { created } = await applyBatch(ws, [
          { op: 'create_arrow', from: refs['tree']!, to: refs['tree.children[0]']! },
        ]);
        const result = await call({ ref: refOf(created, 'arrow') });
        expect(result.isError).toBe(true);
        expect(result.data.error.code).toBe('arrow');
      });

      it('answers not-found for a reference that is nothing', async () => {
        const result = await call({
          ref: `mapping://${PROJECT}/m/ffffffffffffffff`,
        });
        expect(result.isError).toBe(true);
        expect(result.data.error.code).toBe('not-found');
      });

      it('answers wrong-kind for a reference that is not a container or a marking', async () => {
        const annotation = readProject(ws.dir).annotations[0]!.id.replaceAll('-', '');
        const result = await call({
          ref: `mapping://${PROJECT}/a/${annotation.slice(0, 8)}`,
        });
        expect(result.isError).toBe(true);
        expect(result.data.error.code).toBe('wrong-kind');
      });
    });

    describe('round trip', () => {
      it.each(trees)(
        'creates the %s entry again: the same rectangles, the same tree',
        async (name, tree) => {
          const where = made.get(name)!;
          const first = await read({ ref: where.container, refs: true });
          const entry = first.trees[0]!;
          expect(entry.omitted).toEqual([]);
          const { project: after, created } = await applyBatch(ws, [
            ADD_CONTAINER,
            tree_('$c', entry.tree, { at: entry.at }),
          ]);
          const again = await read({
            ref: refOf(created, 'container'),
            refs: true,
          });
          expect(again.trees).toHaveLength(1);
          expect(again.trees[0]!.tree).toEqual(tree);
          const original = readProject(ws.dir);
          const paths = Object.keys(entry.refs!);
          expect(Object.keys(again.trees[0]!.refs!)).toEqual(paths);
          for (const path of paths) {
            expect(markingOf(after, again.trees[0]!.refs![path]!).rect, path).toEqual(
              markingOf(original, entry.refs![path]!).rect,
            );
          }
        },
        60_000,
      );
    });

    describe('preview', () => {
      it('reads a tree a batch would create, by the `$alias` of its container', async () => {
        const before = readProject(ws.dir).revision;
        const result = await read({
          ref: '$c',
          operations: [ADD_CONTAINER, tree_('$c', samples.deep)],
        });
        expect(result.alias).toBe('$c');
        expect(result.provisional).toBe(true);
        expect(result.preview).toMatchObject({ operations: 2 });
        expect(result.trees[0]!.tree).toEqual(samples.deep);
        // Nothing is written.
        expect(readProject(ws.dir).revision).toBe(before);
      });

      it('reads the batch of an `operationsFile`', async () => {
        const result = await read({
          ref: '$c',
          operationsFile: `${ws.base}/scratch/ops.json`,
        });
        expect(result.trees[0]!.tree).toEqual(samples.team);
      });

      it('reads an open proposal, by the final reference of its container', async () => {
        const proposed = await propose(ws.mcp, PROJECT, [
          ADD_CONTAINER,
          tree_('$c', samples.deep),
        ]);
        if (!proposed.valid) throw new Error(JSON.stringify(proposed.errors));
        const container = refOf(proposed.created as Created[], 'container');
        const result = await read({ ref: container, proposal: proposed.proposal.ref });
        expect(result.preview?.proposal).toBe(proposed.proposal.ref);
        expect(result.trees[0]!.tree).toEqual(samples.deep);
        // Both: a batch over the proposal reads the proposal's tree changed by the batch.
        const both = await read({
          ref: container,
          proposal: proposed.proposal.ref,
          operations: [{ op: 'update_container', container, name: 'Renamed' }],
        });
        expect(both.trees[0]!.tree).toEqual(samples.deep);
        // Leave the project as it was: apply the proposal.
        acceptAllAndApply(ws.dir, proposed.proposal.id);
      });

      it('answers invalid-batch for a batch that does not plan', async () => {
        const result = await call({
          ref: '$c',
          operations: [ADD_CONTAINER, tree_('$c', { type: 'nope/missing' })],
        });
        expect(result.isError).toBe(true);
        expect(result.data.error.code).toBe('invalid-batch');
      });

      it('plans the same tree the preview reads', async () => {
        const planned = await plan(ws.mcp, [ADD_CONTAINER, tree_('$c', samples.team)]);
        expect(planned.valid).toBe(true);
      });
    });

    it('reads a tree above 1,000 nodes whole, with a warning', async () => {
      // Each `create_tree` takes at most 1,000 nodes; trees inside one another go further.
      const inside = (): unknown => ({
        op: 'create_tree',
        inside: '$s',
        tree: wideTree(kit, 400),
      });
      const result = await read({
        ref: '$c',
        operations: [
          ADD_CONTAINER,
          tree_('$c', { type: kit.stack, as: '$s', children: [{ type: kit.leaf }] }),
          inside(),
          inside(),
          inside(),
        ],
      });
      expect(result.trees).toHaveLength(1);
      expect(result.trees[0]!.nodes).toBe(2 + 3 * 400);
      expect(result.trees[0]!.warning).toMatch(/1,000/);
    }, 120_000);

    it('warns that a tree deeper than 32 levels cannot be created again as one tree', async () => {
      // 32 levels is the most one `create_tree` takes; a second tree inside the deepest node goes further.
      let node: IntentNode = { type: kit.stack, as: '$deep' };
      for (let level = 1; level < 32; level += 1)
        node = { type: kit.stack, children: [node] };
      const result = await read({
        ref: '$c',
        operations: [
          ADD_CONTAINER,
          tree_('$c', node),
          { op: 'create_tree', inside: '$deep', tree: chainTree(kit, 3) },
        ],
      });
      expect(result.trees).toHaveLength(1);
      expect(result.trees[0]!.warning).toMatch(/35 levels/);
    }, 120_000);
  },
);
