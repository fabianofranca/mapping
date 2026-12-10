import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
  tree_,
  type Served,
} from './createTreeSupport';
import { ok, propose, readProject, readProposal } from './proposalSupport';

// Decision 2 of #3609 for `update_tree`: the proposal's changes come from `computeChanges`, which compares by id, so
// a tree edited and applied with `update_tree` gives, for each instance a node cites, only `update` and `position`
// changes on its marking and annotation ids, and never a `remove` or a `create` with those ids. A removed instance
// is a `remove`, a new node a `create`. `revise_proposal` takes the operation, and the stored operation keeps an
// inline tree whole and a `file` by its path. The update's input comes from `get_tree` with `refs: true`.

interface Read {
  root: string;
  tree: IntentNode;
  refs: Record<string, string>;
}

const withRefs = (
  node: IntentNode,
  refs: Record<string, string>,
  path: string,
): IntentNode => ({
  ...node,
  ref: refs[path]!,
  ...(node.children === undefined
    ? {}
    : {
        children: node.children.map((c, i) =>
          withRefs(c, refs, `${path}.children[${i}]`),
        ),
      }),
});

const idOfRef = (project: ReturnType<typeof readProject>, ref: string): string => {
  const code = ref.split('/').at(-1)!;
  return project.markings.find((m) => m.id.replaceAll('-', '').startsWith(code))!.id;
};

describe.each(SCREEN_LIBRARIES)(
  'update_tree in a proposal on the shared library $id',
  (lib: ScreenLibrary) => {
    const kit = kitOf(lib);
    const team = treeSamples(lib).team;
    let ws: Served;
    let container: string;
    let read: Read;
    let tree: IntentNode;

    beforeAll(async () => {
      ws = await libraryWorkspace([lib]);
      const built = await applyBatch(ws, [ADD_CONTAINER, tree_('$c', team)]);
      container = built.created.find((c) => c.kind === 'container')!.ref!;
      const got = await ws.mcp.call<{ trees: Read[] }>('get_tree', {
        project: PROJECT,
        ref: container,
        refs: true,
      });
      read = got.data.trees[0]!;
      tree = withRefs(read.tree, read.refs, 'tree');
    }, 90_000);

    afterAll(async () => {
      await ws?.close();
    });

    // A tree that differs from the stored one (a proposal of no change is refused).
    const renamedTree = (): IntentNode => ({ ...tree, name: 'Renamed screen' });
    const update = (next: unknown, extra: Record<string, unknown> = {}) => ({
      op: 'update_tree',
      marking: read.root,
      tree: next,
      ...extra,
    });

    /** The ids of the instances a tree cites, with the annotation that draws each. */
    function citedIds(
      project: ReturnType<typeof readProject>,
      node: IntentNode,
    ): string[] {
      const ids: string[] = [];
      const walk = (n: IntentNode) => {
        const markingId = idOfRef(project, n.ref as string);
        ids.push(markingId);
        const drawing = project.annotations.find((a) => a.markingId === markingId);
        if (drawing !== undefined) ids.push(drawing.id);
        n.children?.forEach(walk);
      };
      walk(node);
      return ids;
    }

    async function proposedChanges(next: unknown) {
      const proposed = await propose(ws.mcp, PROJECT, [update(next)]);
      expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
      return readProposal(ws.dir, proposed.proposal.id).changes;
    }

    it('a value, a name, a reorder and a move give only update and position changes on the kept ids', async () => {
      const project = readProject(ws.dir);
      const bar = tree.children![0]!;
      const column = tree.children![1]!;
      const key = Object.keys(column.children![1]!.values ?? {})[0];
      const next: IntentNode = {
        ...tree,
        children: [
          { ...bar, name: 'Top bar' },
          {
            ...column,
            children: [
              ...column
                .children!.slice(1)
                .map((c, i) =>
                  i === 0 && key !== undefined
                    ? { ...c, values: { ...c.values, [key]: 'Changed' } }
                    : c,
                ),
              column.children![0]!,
            ],
          },
        ],
      };
      const changes = await proposedChanges(next);
      const kept = new Set(citedIds(project, tree));
      const touching = changes.filter((c) => kept.has(c.entityId));
      expect(touching.length).toBeGreaterThan(0);
      for (const change of touching) {
        expect(change.kind).toBe('update');
      }
      expect(changes.some((c) => c.kind !== 'update' && kept.has(c.entityId))).toBe(
        false,
      );
      expect(touching.some((c) => c.field === 'position')).toBe(true);
    });

    it('a removed instance is a remove and a new node a create, and the rest stays an update', async () => {
      const project = readProject(ws.dir);
      const column = tree.children![1]!;
      const gone = column.children![column.children!.length - 1]!;
      const next: IntentNode = {
        ...tree,
        children: [
          tree.children![0]!,
          {
            ...column,
            children: [...column.children!.slice(0, -1), { type: kit.leaf }],
          },
        ],
      };
      const changes = await proposedChanges(next);
      const goneId = idOfRef(project, gone.ref as string);
      expect(changes.some((c) => c.kind === 'remove' && c.entityId === goneId)).toBe(
        true,
      );
      expect(changes.some((c) => c.kind === 'create' && c.entity === 'marking')).toBe(
        true,
      );
      const survivors = new Set(
        citedIds(project, {
          ...tree,
          children: [
            tree.children![0]!,
            { ...column, children: column.children!.slice(0, -1) },
          ],
        }),
      );
      expect(changes.some((c) => c.kind !== 'update' && survivors.has(c.entityId))).toBe(
        false,
      );
    });

    it('a move to another parent keeps the ids: only update changes on the moved instance', async () => {
      const project = readProject(ws.dir);
      const bar = tree.children![0]!;
      const column = tree.children![1]!;
      const moved = column.children![column.children!.length - 1]!;
      // The moved node goes into a new stack inside the column; the instance keeps its ref and its ids.
      const next: IntentNode = {
        ...tree,
        children: [
          bar,
          {
            ...column,
            children: [
              ...column.children!.slice(0, -1),
              { type: kit.stack, children: [moved] },
            ],
          },
        ],
      };
      const changes = await proposedChanges(next);
      const movedId = idOfRef(project, moved.ref as string);
      const own = changes.filter((c) => c.entityId === movedId);
      expect(own.every((c) => c.kind === 'update')).toBe(true);
    });

    it('revise_proposal takes the operation', async () => {
      const seeded = await propose(ws.mcp, PROJECT, [
        { ...ADD_CONTAINER, name: 'Seed frame' },
      ]);
      const revised = ok(
        await ws.mcp.call<{ revised: boolean; errors?: unknown[] }>('revise_proposal', {
          project: PROJECT,
          ref: seeded.proposal.ref,
          operations: [update({ ...tree, children: [tree.children![0]!] })],
        }),
      );
      expect(revised.errors).toBeUndefined();
      expect(revised.revised).toBe(true);
    });

    it('stores an inline tree whole', async () => {
      const proposed = await propose(ws.mcp, PROJECT, [update(renamedTree())]);
      const stored = readProposal(ws.dir, proposed.proposal.id);
      expect(stored.operations[0]).toMatchObject({
        op: 'update_tree',
        marking: read.root,
        tree: { type: tree.type },
      });
    });

    it('stores a `file` by its path', async () => {
      writeFileSync(join(ws.dir, 'edited.json'), JSON.stringify(renamedTree()));
      const proposed = await propose(ws.mcp, PROJECT, [
        { op: 'update_tree', marking: read.root, file: 'edited.json' },
      ]);
      expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
      const stored = readProposal(ws.dir, proposed.proposal.id);
      expect(stored.operations[0]).toMatchObject({
        op: 'update_tree',
        file: 'edited.json',
      });
      expect(stored.operations[0]).not.toHaveProperty('tree');
    });
  },
);
