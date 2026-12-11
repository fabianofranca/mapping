import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../support/screenLibraries';
import { treeSamples } from '../support/treeSamples';
import {
  ADD_CONTAINER,
  PROJECT,
  applyBatch,
  codesByNode,
  kitOf,
  libraryWorkspace,
  plan,
  preOrder,
  rawCall,
  tree_,
  wideTree,
  type Served,
  type TreePlan,
} from './createTreeSupport';

// The `update_tree` batch operation through the MCP (stage #3609, phase A2), on both shared screen libraries: the
// schema, the `file`, the summary line, `created`, `treeUpdates`, the problems by node, the aliases of a matched
// node, the budget and the previews. The input of every update is built from `get_tree` with `refs: true`
// (`nodeRefs` is phase A3's), so a node's `ref` is the one the map gives.

interface Edit {
  readonly root: string;
  readonly tree: IntentNode;
  readonly refs: Record<string, string>;
}

interface Updated {
  ref: string;
  node: string;
  changed: string[];
}
interface Removed {
  ref: string;
  name: string | null;
  type: string | null;
  descendants: number;
  omitted: number;
}
interface TreeUpdates {
  op: number;
  root: string;
  updated: Updated[];
  removed: Removed[];
  unchanged: number;
}
type UpdatePlan = TreePlan & { treeUpdates?: TreeUpdates[] };

/** The tree of the screen with a `ref` on every node, from the map `get_tree` gives with `refs: true`. */
async function editable(ws: Served, container: string): Promise<Edit> {
  const read = await ws.mcp.call<{
    trees: { root: string; tree: IntentNode; refs: Record<string, string> }[];
  }>('get_tree', { project: PROJECT, ref: container, refs: true });
  const [entry] = read.data.trees;
  if (entry === undefined) throw new Error('no tree');
  const withRefs = (node: IntentNode, path: string): IntentNode => ({
    ...node,
    ref: entry.refs[path]!,
    ...(node.children === undefined
      ? {}
      : { children: node.children.map((c, i) => withRefs(c, `${path}.children[${i}]`)) }),
  });
  return { root: entry.root, tree: withRefs(entry.tree, 'tree'), refs: entry.refs };
}

const update = (marking: string, tree: unknown, extra: Record<string, unknown> = {}) => ({
  op: 'update_tree',
  marking,
  tree,
  ...extra,
});

/** A copy of the tree with the node at `path` (indexes of `children`) replaced by `change(node)`. */
function edited(
  node: IntentNode,
  path: readonly number[],
  change: (n: IntentNode) => IntentNode,
): IntentNode {
  if (path.length === 0) return change(node);
  const [head, ...rest] = path;
  return {
    ...node,
    children: node.children!.map((c, i) => (i === head ? edited(c, rest, change) : c)),
  };
}

describe.each(SCREEN_LIBRARIES)(
  'update_tree on the shared library $id',
  (lib: ScreenLibrary) => {
    const kit = kitOf(lib);
    const team = treeSamples(lib).team;
    let ws: Served;
    let container: string;
    let edit: Edit;

    beforeAll(async () => {
      ws = await libraryWorkspace([lib], {
        files: { 'broken.json': '{ "type": ' },
      });
      const built = await applyBatch(ws, [ADD_CONTAINER, tree_('$c', team)]);
      container = built.created.find((c) => c.kind === 'container')!.ref!;
      edit = await editable(ws, container);
      await writeTreeFile();
    }, 90_000);

    afterAll(async () => {
      await ws?.close();
    });

    async function writeTreeFile(): Promise<void> {
      const { writeFileSync } = await import('node:fs');
      const { join } = await import('node:path');
      writeFileSync(join(ws.dir, 'edited.json'), JSON.stringify(edit.tree));
    }

    const run = (operations: unknown[]): Promise<UpdatePlan> => plan(ws.mcp, operations);

    it('the tree read with refs changes nothing: the summary says 0 updated, 0 created, 0 removed', async () => {
      const reply = await run([update(edit.root, edit.tree)]);
      expect(reply.valid).toBe(true);
      expect(reply.changes.markings).toEqual({ created: 0, updated: 0, deleted: 0 });
      expect(reply.summary[0]).toMatch(
        /^0\. Update the tree ".* › .*" \(0 updated, 0 created, 0 removed, \d+ unchanged\)$/,
      );
      const [entry] = reply.treeUpdates!;
      expect(entry).toMatchObject({ op: 0, updated: [], removed: [] });
      expect(entry!.unchanged).toBe(preOrder(edit.tree).length);
      expect(reply.created).toEqual([]);
    });

    it('a changed value is an update that keeps the ids, listed as values.<key> in the report', async () => {
      const path = [1, 0];
      const leaf = path.reduce<IntentNode>((n, i) => n.children![i]!, edit.tree);
      const key = Object.keys(leaf.values ?? {})[0]!;
      const next = edited(edit.tree, path, (n) => ({
        ...n,
        values: { ...n.values, [key]: 'Changed text' },
      }));
      const reply = await run([update(edit.root, next)]);
      expect(reply.valid).toBe(true);
      expect(reply.changes.markings?.created).toBe(0);
      expect(reply.changes.annotations).toMatchObject({ created: 0, deleted: 0 });
      const [entry] = reply.treeUpdates!;
      expect(entry!.updated).toEqual([
        {
          ref: leaf.ref,
          node: 'tree.children[1].children[0]',
          changed: [`values.${key}`],
        },
      ]);
      expect(entry!.removed).toEqual([]);
      expect(reply.summary[0]).toContain('(1 updated, 0 created, 0 removed,');
    });

    it('a node without ref is created, with created entries that carry the node and the alias', async () => {
      const next = edited(edit.tree, [1], (n) => ({
        ...n,
        children: [...n.children!, { type: kit.leaf, as: '$extra' }],
      }));
      const reply = await run([update(edit.root, next)]);
      expect(reply.valid).toBe(true);
      const made = reply.created.filter((c) => c.kind === 'marking');
      expect(made).toHaveLength(1);
      expect(made[0]).toMatchObject({
        op: 0,
        alias: '$extra',
        node: `tree.children[1].children[${edit.tree.children![1]!.children!.length}]`,
      });
      expect(reply.summary[0]).toContain('1 created');
    });

    it('a member no node cites is removed with its descendants, and the report counts them', async () => {
      const column = edit.tree.children![1]!;
      const next = { ...edit.tree, children: [edit.tree.children![0]!] };
      const reply = await run([update(edit.root, next)]);
      expect(reply.valid).toBe(true);
      const [entry] = reply.treeUpdates!;
      expect(entry!.removed).toHaveLength(1);
      expect(entry!.removed[0]).toMatchObject({
        ref: column.ref,
        descendants: preOrder(column).length - 1,
        omitted: 0,
      });
      expect(reply.changes.markings?.deleted).toBe(preOrder(column).length);
    });

    it('a reorder is an update with changed: position', async () => {
      const column = edit.tree.children![1]!;
      const swapped = { ...column, children: [...column.children!].reverse() };
      const next = edited(edit.tree, [1], () => swapped);
      const reply = await run([update(edit.root, next)]);
      expect(reply.valid).toBe(true);
      const [entry] = reply.treeUpdates!;
      expect(entry!.updated.length).toBeGreaterThan(0);
      expect(entry!.updated.every((u) => u.changed.includes('position'))).toBe(true);
      expect(reply.changes.markings?.created).toBe(0);
      expect(reply.changes.markings?.deleted).toBe(0);
    });

    it('the alias of a matched node is usable by a later operation', async () => {
      const next = edited(edit.tree, [0], (n) => ({ ...n, as: '$bar' }));
      const reply = await run([
        update(edit.root, next),
        { op: 'update_marking', marking: '$bar', name: 'Top bar' },
      ]);
      expect(reply.valid).toBe(true);
      expect(reply.changes.markings?.updated).toBeGreaterThan(0);
    });

    it('a failed update makes its aliases unavailable: alias-unavailable', async () => {
      const next = edited(edit.tree, [0], (n) => ({
        ...n,
        as: '$bar',
        type: 'nope/none',
      }));
      const reply = await run([
        update(edit.root, next),
        { op: 'update_marking', marking: '$bar', name: 'Top bar' },
      ]);
      expect(reply.valid).toBe(false);
      expect(reply.errors!.map((e) => e.code)).toContain('alias-unavailable');
    });

    it('the report survives a member that the batch created and the update removes', async () => {
      const reply = await run([
        ADD_CONTAINER,
        tree_('$c', {
          type: kit.stack,
          as: '$root',
          children: [{ type: kit.leaf, as: '$gone' }],
        }),
        update('$root', { ref: '$root', type: kit.stack }),
      ]);
      expect(reply.valid, JSON.stringify(reply.errors)).toBe(true);
      expect(reply.treeUpdates![0]!.removed).toHaveLength(1);
    });

    it('the report survives a later operation that deletes what the update reported', async () => {
      const leaf = edit.tree.children![1]!.children![0]!;
      const next = edited(edit.tree, [1, 0], (n) => ({ ...n, name: 'Renamed leaf' }));
      const reply = await run([
        update(edit.root, next),
        { op: 'delete_marking', marking: leaf.ref },
      ]);
      expect(reply.valid, JSON.stringify(reply.errors)).toBe(true);
      expect(reply.treeUpdates![0]!.updated.map((u) => u.node)).toContain(
        'tree.children[1].children[0]',
      );
    });

    describe('the problems, by node', () => {
      it('a ref that does not resolve is not-found at its node', async () => {
        const next = edited(edit.tree, [0], (n) => ({
          ...n,
          ref: 'mapping://screens/m/zzzzzz',
        }));
        const reply = await run([update(edit.root, next)]);
        expect(reply.valid).toBe(false);
        expect(codesByNode(reply)).toContainEqual(['tree.children[0]', 'not-found']);
        expect(reply.errors![0]).toMatchObject({ index: 0, op: 'update_tree' });
        expect(reply.changes.markings?.updated).toBe(0);
      });

      it('the same ref on two nodes is invalid-arguments at the second', async () => {
        const next = edited(edit.tree, [1], (n) => ({
          ...n,
          children: n.children!.map((c, i) =>
            i === 1 ? { ...c, ref: n.children![0]!.ref } : c,
          ),
        }));
        const reply = await run([update(edit.root, next)]);
        expect(reply.valid).toBe(false);
        expect(codesByNode(reply)).toContainEqual([
          'tree.children[1].children[1]',
          'invalid-arguments',
        ]);
      });

      it('a changed type is invalid-arguments at the node', async () => {
        const next = edited(edit.tree, [0], (n) => ({
          ...n,
          type: kit.leaf,
          values: {},
        }));
        const reply = await run([update(edit.root, next)]);
        expect(reply.valid).toBe(false);
        const problem = reply.errors!.find((e) => e.node === 'tree.children[0]')!;
        expect(problem.code).toBe('invalid-arguments');
        expect(problem.message).toContain('differs from the instance');
      });

      it('every problem comes at once, with index, op, node and code', async () => {
        const next = edited(
          edited(edit.tree, [0], (n) => ({ ...n, ref: 'mapping://screens/m/zzzzzz' })),
          [1],
          (n) => ({ ...n, children: [{ type: 'nope/none' }] }),
        );
        const reply = await run([update(edit.root, next)]);
        expect(reply.valid).toBe(false);
        const nodes = reply.errors!.map((e) => e.node);
        expect(nodes).toContain('tree.children[0]');
        expect(nodes).toContain('tree.children[1].children[0]');
        for (const error of reply.errors!) {
          expect(error).toMatchObject({ index: 0, op: 'update_tree' });
        }
      });
    });

    describe('the schema', () => {
      const send = (op: Record<string, unknown>) =>
        rawCall(ws.mcp, 'plan_changes', { project: PROJECT, operations: [op] });

      it('refuses both tree and file, and neither', async () => {
        const both = await run([update(edit.root, edit.tree, { file: 'edited.json' })]);
        expect(both.valid).toBe(false);
        expect(both.errors![0]).toMatchObject({
          op: 'update_tree',
          code: 'invalid-arguments',
        });
        const neither = await run([{ op: 'update_tree', marking: edit.root }]);
        expect(neither.valid).toBe(false);
        expect(neither.errors![0]).toMatchObject({
          op: 'update_tree',
          code: 'invalid-arguments',
        });
      });

      it('refuses a key it does not take (container, inside, at, as, rect)', async () => {
        for (const extra of [
          { container: container },
          { inside: edit.root },
          { at: { x: 0, y: 0 } },
          { as: '$x' },
          { rect: { x: 0, y: 0, width: 1, height: 1 } },
        ]) {
          const refused = await send({ ...update(edit.root, edit.tree), ...extra });
          expect(refused.isError).toBe(true);
        }
      });

      it('an observation marking or an arrow is invalid-arguments', async () => {
        const made = await applyBatch(ws, [
          {
            op: 'create_marking',
            container,
            rect: { x: 5, y: 5, width: 40, height: 40 },
            as: '$obs',
          },
        ]);
        const observation = made.created.find((c) => c.kind === 'marking')!.ref!;
        const reply = await run([update(observation, edit.tree)]);
        expect(reply.valid).toBe(false);
        expect(reply.errors![0]).toMatchObject({
          op: 'update_tree',
          code: 'invalid-arguments',
        });
        expect(reply.errors![0]!.message).toContain('get_tree');
      });
    });

    it('takes the tree from a file', async () => {
      const reply = await run([
        { op: 'update_tree', marking: edit.root, file: 'edited.json' },
      ]);
      expect(reply.valid).toBe(true);
      expect(reply.summary[0]).toContain('0 updated, 0 created, 0 removed');
    });

    it('a file that is not JSON is invalid-arguments', async () => {
      const reply = await run([
        { op: 'update_tree', marking: edit.root, file: 'broken.json' },
      ]);
      expect(reply.valid).toBe(false);
      expect(reply.errors![0]).toMatchObject({
        op: 'update_tree',
        code: 'invalid-arguments',
      });
    });

    describe('the budget', () => {
      it('propose_changes takes 1,000 nodes in all: an update over it is an error', async () => {
        const big = {
          ...edit.tree,
          children: [
            ...edit.tree.children!,
            ...Array.from({ length: 1000 }, () => ({ type: kit.leaf })),
          ],
        };
        const reply = await ws.mcp.call<UpdatePlan>('propose_changes', {
          project: PROJECT,
          title: 'Too big',
          operations: [update(edit.root, big)],
        });
        expect(reply.data.valid).toBe(false);
        expect(reply.data.errors![0]).toMatchObject({
          op: 'update_tree',
          code: 'invalid-arguments',
        });
      });

      it('plan_changes takes it, with the hint to split a valid plan above 1,000 nodes', async () => {
        const wide = {
          ...edit.tree,
          children: [
            edit.tree.children![0]!,
            {
              ...edit.tree.children![1]!,
              children: Array.from({ length: 900 }, () => ({ type: kit.leaf })),
            },
          ],
        };
        const reply = await run([
          ADD_CONTAINER,
          tree_('$c', wideTree(kit, 200)),
          update(edit.root, wide),
        ]);
        expect(reply.valid, JSON.stringify(reply.errors)).toBe(true);
        expect(reply.hint).toContain('1,000');
        expect(reply.hint).toContain('split');
      });
    });

    describe('the previews', () => {
      it('render_container draws a batch with an update_tree', async () => {
        const next = edited(edit.tree, [0], (n) => ({ ...n, name: 'Renamed bar' }));
        const result = await ws.mcp.client.callTool({
          name: 'render_container',
          arguments: {
            project: PROJECT,
            ref: container,
            operations: [update(edit.root, next)],
            ...(lib.nature === 'rich' ? { drawingMode: 'light' } : {}),
          },
        });
        expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
      }, 60_000);

      it('get_perspective previews a batch with an update_tree', async () => {
        const next = edited(edit.tree, [0], (n) => ({ ...n, name: 'Renamed bar' }));
        const reply = await ws.mcp.call<{ preview?: unknown }>('get_perspective', {
          project: PROJECT,
          id: '$view',
          operations: [
            { op: 'add_perspective', as: '$view', name: 'View' },
            update(edit.root, next),
          ],
        });
        expect(reply.isError).toBe(false);
        expect(reply.data.preview).toBeDefined();
      });
    });
  },
);
