import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../support/screenLibraries';
import { treeSamples } from '../support/treeSamples';
import {
  ADD_CONTAINER,
  PROJECT,
  applyBatch,
  kitOf,
  libraryWorkspace,
  plan,
  preOrder,
  tree_,
  type Served,
} from './createTreeSupport';

// The round trip of `get_tree` with `nodeRefs` and `update_tree` (stage #3609, phase A3), through the MCP, on both
// shared screen libraries (decision 18): (a) the tree read with `nodeRefs` and sent back changes nothing; (b) an
// edited tree T applied with `update_tree` reads back as the `create_tree` of T in an empty container of the same
// size; (c) every member a node cites keeps its marking id.

interface Entry {
  root: string;
  tree: IntentNode;
}

async function read(ws: Served, ref: string, nodeRefs: boolean): Promise<Entry> {
  const got = await ws.mcp.call<{ trees: Entry[] }>('get_tree', {
    project: PROJECT,
    ref,
    nodeRefs,
  });
  const [entry] = got.data.trees;
  if (entry === undefined) throw new Error('no tree');
  return entry;
}

/** A copy of the tree without the `ref` keys: the `create_tree` input. */
function withoutRefs(node: IntentNode): IntentNode {
  const { children, ...rest } = node;
  delete (rest as { ref?: string }).ref;
  return { ...rest, ...(children ? { children: children.map(withoutRefs) } : {}) };
}

const refsOf = (node: IntentNode): string[] => preOrder(node).map((n) => n.ref as string);

describe.each(SCREEN_LIBRARIES)(
  'get_tree nodeRefs and update_tree round trip on the shared library $id',
  (lib: ScreenLibrary) => {
    const kit = kitOf(lib);
    const samples = Object.entries(treeSamples(lib)).filter(
      (pair): pair is [string, IntentNode] => pair[1] !== undefined,
    );
    let ws: Served;
    const screens = new Map<string, string>();

    beforeAll(async () => {
      ws = await libraryWorkspace([lib]);
      for (const [name, tree] of samples) {
        const built = await applyBatch(ws, [ADD_CONTAINER, tree_('$c', tree)]);
        screens.set(name, built.created.find((c) => c.kind === 'container')!.ref!);
      }
    }, 120_000);

    afterAll(async () => {
      await ws?.close();
    });

    it.each(samples.map(([name]) => name))(
      '(a) the %s sample read with nodeRefs and sent back changes nothing',
      async (name) => {
        const entry = await read(ws, screens.get(name)!, true);
        const reply = await plan(ws.mcp, [
          { op: 'update_tree', marking: entry.root, tree: entry.tree },
        ]);
        expect(reply.valid).toBe(true);
        expect(reply.changes.markings).toEqual({ created: 0, updated: 0, deleted: 0 });
        expect(reply.changes.annotations).toMatchObject({ created: 0, deleted: 0 });
        expect(reply.summary[0]).toContain('(0 updated, 0 created, 0 removed,');
      },
    );

    it.each(samples.map(([name]) => name))(
      '(b) and (c) the edited %s sample reads back as create_tree leaves it, and keeps the ids it cites',
      async (name) => {
        const entry = await read(ws, screens.get(name)!, true);
        // The edit: a new name on the root and a new leaf at the end of the first node that takes one.
        const edited: IntentNode = {
          ...entry.tree,
          name: 'Edited screen',
          children: [
            ...(entry.tree.children ?? []),
            { type: kit.leaf, name: 'Added leaf' },
          ],
        };
        const before = refsOf(entry.tree);
        const built = await applyBatch(ws, [
          ADD_CONTAINER,
          tree_('$c', withoutRefs(edited)),
        ]);
        const fresh = built.created.find((c) => c.kind === 'container')!.ref!;
        await applyBatch(ws, [{ op: 'update_tree', marking: entry.root, tree: edited }]);
        const updated = await read(ws, screens.get(name)!, true);
        const created = await read(ws, fresh, false);
        expect(withoutRefs(updated.tree)).toEqual(created.tree);
        expect(refsOf(updated.tree).slice(0, before.length)).toEqual(
          expect.arrayContaining(before),
        );
      },
      60_000,
    );
  },
);
