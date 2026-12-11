import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../support/screenLibraries';
import { treeSamples } from '../support/treeSamples';
import {
  ADD_CONTAINER,
  CONTAINER,
  PROJECT,
  applyBatch,
  kitOf,
  levelsOf,
  libraryWorkspace,
  markingEntries,
  markingOf,
  nodePaths,
  plan,
  preOrder,
  rawCall,
  tree_,
  type Served,
} from './createTreeSupport';

// The `create_tree` batch operation through the MCP (stage #3600, phase IT2), on both shared screen libraries:
// what a valid tree creates, the report (`created`, `summary`, aliases), where the root goes, the `file` and the
// arguments the schema refuses. The problems, limits, proposals and previews are in `createTreeProblems.test.ts`;
// the equality with the list of `create_marking` operations in `createTreeParity.test.ts`.

const withTree = (tree: unknown, extra: Record<string, unknown> = {}) => [
  ADD_CONTAINER,
  tree_('$c', tree, extra),
];

/** The sample trees of the library, by name. */
function samplesOf(lib: ScreenLibrary): [string, IntentNode][] {
  const s = treeSamples(lib);
  return [
    ['team', s.team],
    ['deep', s.deep],
    ...(s.named === undefined ? [] : ([['named', s.named]] as [string, IntentNode][])),
  ];
}

describe.each(SCREEN_LIBRARIES)(
  'create_tree on the shared library $id',
  (lib: ScreenLibrary) => {
    const kit = kitOf(lib);
    let ws: Served;

    beforeAll(async () => {
      ws = await libraryWorkspace([lib], {
        files: {
          'tree.json': JSON.stringify(treeSamples(lib).team),
          'broken.json': '{ "type": ',
        },
        scratchFiles: { 'scratch-tree.json': JSON.stringify(treeSamples(lib).team) },
      });
    }, 60_000);

    afterAll(async () => {
      await ws?.close();
    });

    describe('the report', () => {
      it.each(samplesOf(lib))(
        'the %s sample: one marking and one annotation per node, in pre-order, with the node path',
        async (_name, sample) => {
          const reply = await plan(ws.mcp, withTree(sample));
          expect(reply.errors).toBeUndefined();
          expect(reply.valid).toBe(true);
          const paths = nodePaths(sample);
          const mine = reply.created.filter((c) => c.op === 1);
          expect(mine).toHaveLength(paths.length * 2);
          // A marking, then its annotation, node after node.
          expect(mine.map((c) => c.kind)).toEqual(
            paths.flatMap(() => ['marking', 'annotation']),
          );
          expect(mine.map((c) => c.node)).toEqual(paths.flatMap((p) => [p, p]));
          for (const entry of mine)
            expect(entry.ref).toMatch(/^mapping:\/\/.+\/[ma]\/[0-9a-f]+$/);
          expect(reply.changes.markings?.created).toBe(paths.length);
          expect(reply.changes.annotations?.created).toBe(paths.length);
        },
      );

      it('the markings carry their parent and container; the root has no parent', async () => {
        const sample = treeSamples(lib).team;
        const reply = await plan(ws.mcp, withTree(sample));
        const markings = markingEntries(reply);
        const byNode = new Map(markings.map((m) => [m.node, m]));
        const container = reply.created.find((c) => c.kind === 'container');
        expect(markings[0]!.parent).toBeNull();
        expect(markings[0]!.container).toBe(container!.ref);
        for (const entry of markings.slice(1)) {
          const parentPath = entry.node!.replace(/\.children\[\d+\]$/, '');
          expect(entry.parent).toBe(byNode.get(parentPath)!.ref);
          expect(entry.container).toBe(container!.ref);
        }
      });

      it('the applied project has the tree: parents, order of the siblings and values', async () => {
        const sample = treeSamples(lib).team;
        const { project, created } = await applyBatch(ws, withTree(sample));
        const markings = created.filter((c) => c.kind === 'marking');
        const nodes = preOrder(sample);
        expect(markings).toHaveLength(nodes.length);
        const real = markings.map((m) => markingOf(project, m.ref!));
        const paths = nodePaths(sample);
        for (const [i, path] of paths.entries()) {
          const parentPath = path.replace(/\.children\[\d+\]$/, '');
          if (i === 0) expect(real[0]!.parentId).toBeNull();
          else expect(real[i]!.parentId).toBe(real[paths.indexOf(parentPath)]!.id);
        }
        for (const [i, node] of nodes.entries()) {
          const annotation = project.annotations.find((a) => a.markingId === real[i]!.id);
          expect(`${annotation?.type?.specId}/${annotation?.type?.typeId}`).toBe(
            node.type,
          );
        }
      });

      it('the summary is one line for the whole tree: the root, the container, the counts and no rectangle', async () => {
        const sample: IntentNode = { ...treeSamples(lib).team, name: 'Team screen' };
        const reply = await plan(ws.mcp, withTree(sample));
        // The add_container line, then ONE line for the whole tree.
        expect(reply.summary).toHaveLength(2);
        const line = reply.summary[1]!;
        expect(line).toMatch(/^1\. /);
        expect(line).toContain('Team screen');
        expect(line).toContain('Phone frame');
        const instances = preOrder(sample).length;
        expect(line).toMatch(new RegExp(`\\b${instances}\\b`));
        expect(line).toMatch(new RegExp(`\\b${levelsOf(sample)}\\b`));
        expect(line).not.toMatch(/\bx -?\d/);
        expect(line).not.toContain('×');
      });

      it('the aliases of the nodes are in `created`: `as` on the marking, `annotationAs` on the annotation', async () => {
        const sample: IntentNode = {
          ...treeSamples(lib).team,
          as: '$root',
          children: treeSamples(lib).team.children!.map((child, i) =>
            i === 1
              ? {
                  ...child,
                  as: '$col',
                  children: child.children!.map((leaf, j) =>
                    j === 0 ? { ...leaf, annotationAs: '$first' } : leaf,
                  ),
                }
              : child,
          ),
        };
        const reply = await plan(ws.mcp, withTree(sample));
        expect(reply.errors).toBeUndefined();
        const tagged = reply.created.filter((c) => c.alias !== undefined && c.op === 1);
        expect(tagged.map((c) => [c.kind, c.node, c.alias])).toEqual([
          ['marking', 'tree', '$root'],
          ['marking', 'tree.children[1]', '$col'],
          ['annotation', 'tree.children[1].children[0]', '$first'],
        ]);
      });

      it('the following operations use the aliases of the nodes', async () => {
        const sample: IntentNode = {
          ...treeSamples(lib).team,
          as: '$root',
          children: treeSamples(lib).team.children!.map((child, i) =>
            i === 1
              ? {
                  ...child,
                  as: '$col',
                  children: child.children!.map((leaf, j) =>
                    j === 0 ? { ...leaf, annotationAs: '$first' } : leaf,
                  ),
                }
              : child,
          ),
        };
        const reply = await plan(ws.mcp, [
          ...withTree(sample),
          { op: 'update_marking', marking: '$root', name: 'Renamed screen' },
          { op: 'update_annotation', annotation: '$first', name: 'Renamed note' },
        ]);
        expect(reply.errors).toBeUndefined();
        expect(reply.valid).toBe(true);
        const further = await plan(ws.mcp, [
          ...withTree(sample),
          { op: 'create_tree', inside: '$col', tree: { type: kit.leaf } },
        ]);
        expect(further.errors).toBeUndefined();
        expect(further.valid).toBe(true);
        expect(markingEntries(further).filter((c) => c.op === 2)).toHaveLength(1);
        // The new leaf is a child of the column the first tree created.
        const column = further.created.find((c) => c.alias === '$col')!;
        expect(
          further.created.find((c) => c.op === 2 && c.kind === 'marking')!.parent,
        ).toBe(column.ref);
      });

      it('a tree of the types of two applied libraries mixes them', async () => {
        const both = await libraryWorkspace(SCREEN_LIBRARIES);
        try {
          const reply = await plan(both.mcp, [
            ADD_CONTAINER,
            tree_('$c', {
              type: 'ui/column',
              children: [{ type: 'blocks/rule' }, { type: 'ui/divider' }],
            }),
          ]);
          expect(reply.errors).toBeUndefined();
          expect(reply.valid).toBe(true);
          expect(markingEntries(reply)).toHaveLength(3);
        } finally {
          await both.close();
        }
      });
    });

    describe('where the root goes', () => {
      it('with `container` and no `at` the root starts in the corner and, with a fill axis, takes the room', async () => {
        const { project, created } = await applyBatch(
          ws,
          withTree(treeSamples(lib).team),
        );
        const root = markingOf(project, created.find((c) => c.kind === 'marking')!.ref!);
        expect(root.rect.x).toBe(0);
        expect(root.rect.y).toBe(0);
        expect(root.rect.x + root.rect.width).toBe(1280);
      });

      it('`at` is the top-left corner of the root, in container pixels', async () => {
        const { project, created } = await applyBatch(
          ws,
          withTree(treeSamples(lib).team, { at: { x: 40, y: 60 } }),
        );
        const root = markingOf(project, created.find((c) => c.kind === 'marking')!.ref!);
        expect([root.rect.x, root.rect.y]).toEqual([40, 60]);
      });

      it('`container` accepts an id and an existing container', async () => {
        const reply = await plan(ws.mcp, [
          tree_(CONTAINER, { type: kit.stack, children: [{ type: kit.leaf }] }),
        ]);
        expect(reply.errors).toBeUndefined();
        expect(reply.valid).toBe(true);
        expect(markingEntries(reply)).toHaveLength(2);
      });

      const area = {
        op: 'create_marking',
        container: '$c',
        as: '$area',
        rect: { x: 100, y: 100, width: 600, height: 500 },
      };

      it('`inside` an observation marking stores it as the parent and `at` places the root', async () => {
        const { project, created } = await applyBatch(ws, [
          ADD_CONTAINER,
          area,
          {
            op: 'create_tree',
            inside: '$area',
            at: { x: 120, y: 130 },
            tree: { type: kit.labeled.type, values: { [kit.labeled.key]: 'Hi' } },
          },
        ]);
        const markings = created.filter((c) => c.kind === 'marking');
        const parent = markingOf(project, markings[0]!.ref!);
        const root = markingOf(project, markings[1]!.ref!);
        expect(root.parentId).toBe(parent.id);
        expect([root.rect.x, root.rect.y]).toEqual([120, 130]);
      });

      it('`inside` an observation marking without `at` is born centered in the target', async () => {
        const { project, created } = await applyBatch(ws, [
          ADD_CONTAINER,
          area,
          {
            op: 'create_tree',
            inside: '$area',
            tree: { type: kit.labeled.type, values: { [kit.labeled.key]: 'Hi' } },
          },
        ]);
        const markings = created.filter((c) => c.kind === 'marking');
        const parent = markingOf(project, markings[0]!.ref!);
        const root = markingOf(project, markings[1]!.ref!);
        expect(root.parentId).toBe(parent.id);
        const cx = root.rect.x + root.rect.width / 2;
        const cy = root.rect.y + root.rect.height / 2;
        expect(Math.abs(cx - 400)).toBeLessThanOrEqual(2);
        expect(Math.abs(cy - 350)).toBeLessThanOrEqual(2);
      });

      it('`inside` an existing instance with a slot adds the tree to it, as a child', async () => {
        const first = await applyBatch(ws, withTree({ type: kit.root }));
        const existing = first.created.find((c) => c.kind === 'marking')!;
        const reply = await plan(ws.mcp, [
          {
            op: 'create_tree',
            inside: existing.ref,
            tree: { type: kit.stack, children: [{ type: kit.leaf }] },
          },
        ]);
        expect(reply.errors).toBeUndefined();
        expect(reply.valid).toBe(true);
        const [rootEntry, childEntry] = markingEntries(reply);
        expect(rootEntry!.parent).toBe(existing.ref);
        expect(childEntry!.parent).toBe(rootEntry!.ref);
        const applied = await applyBatch(ws, [
          {
            op: 'create_tree',
            inside: existing.ref,
            tree: { type: kit.stack },
          },
        ]);
        const added = markingOf(applied.project, applied.created[0]!.ref!);
        expect(added.parentId).toBe(markingOf(applied.project, existing.ref!).id);
      });

      it('the root `slot` picks the slot of an `inside` component', async () => {
        const first = await applyBatch(ws, withTree({ type: kit.root }));
        const existing = first.created.find((c) => c.kind === 'marking')!;
        const reply = await plan(ws.mcp, [
          {
            op: 'create_tree',
            inside: existing.ref,
            tree: {
              type: kit.labeled.type,
              slot: kit.contentSlot,
              values: { [kit.labeled.key]: 'Go' },
            },
          },
        ]);
        expect(reply.errors).toBeUndefined();
        expect(reply.valid).toBe(true);
        expect(reply.issues.new).toEqual([]);
      });

      it('`inside` an instance created earlier in the batch (alias)', async () => {
        const reply = await plan(ws.mcp, [
          ADD_CONTAINER,
          tree_('$c', { type: kit.root, as: '$screen' }),
          {
            op: 'create_tree',
            inside: '$screen',
            tree: { type: kit.stack, as: '$stack' },
          },
          { op: 'create_tree', inside: '$stack', tree: { type: kit.leaf } },
        ]);
        expect(reply.errors).toBeUndefined();
        expect(reply.valid).toBe(true);
        const parents = markingEntries(reply).map((m) => m.parent);
        const refs = markingEntries(reply).map((m) => m.ref);
        expect(parents).toEqual([null, refs[0], refs[1]]);
      });

      it('`at` with `inside` a component with a slot is ignored, with an ignored-argument warning at the tree', async () => {
        const reply = await plan(ws.mcp, [
          ADD_CONTAINER,
          tree_('$c', { type: kit.root, as: '$screen' }),
          {
            op: 'create_tree',
            inside: '$screen',
            at: { x: 500, y: 500 },
            tree: { type: kit.stack },
          },
        ]);
        expect(reply.errors).toBeUndefined();
        expect(reply.valid).toBe(true);
        const ignored = (reply.warnings ?? []).filter(
          (w) => w.code === 'ignored-argument',
        );
        expect(ignored).toHaveLength(1);
        expect(ignored[0]).toMatchObject({ node: 'tree' });
        expect(ignored[0]!.op ?? ignored[0]!.index).toBe(2);
      });

      it('the root asks for no size, so there is no ignored-size warning', async () => {
        const reply = await plan(ws.mcp, withTree(treeSamples(lib).team));
        expect(reply.warnings ?? []).toEqual([]);
      });
    });

    describe('the file', () => {
      const team = treeSamples(lib).team;

      it('a .json inside the roots gives the same tree as inline', async () => {
        const inline = await plan(ws.mcp, withTree(team));
        const viaFile = await plan(ws.mcp, [
          ADD_CONTAINER,
          { op: 'create_tree', container: '$c', file: 'tree.json' },
        ]);
        expect(viaFile.errors).toBeUndefined();
        expect(viaFile.valid).toBe(true);
        const shape = (r: typeof inline) => r.created.map((c) => [c.op, c.kind, c.node]);
        expect(shape(viaFile)).toEqual(shape(inline));
      });

      it('a .json in the scratch folder is read too', async () => {
        const reply = await plan(ws.mcp, [
          ADD_CONTAINER,
          {
            op: 'create_tree',
            container: '$c',
            file: `${ws.base}/scratch/scratch-tree.json`,
          },
        ]);
        expect(reply.errors).toBeUndefined();
        expect(reply.valid).toBe(true);
        expect(markingEntries(reply)).toHaveLength(preOrder(team).length);
      });

      it('a file that is not a .json is invalid-arguments, without a node', async () => {
        const reply = await plan(ws.mcp, [
          ADD_CONTAINER,
          { op: 'create_tree', container: '$c', file: 'tree.txt' },
        ]);
        expect(reply.valid).toBe(false);
        expect(reply.errors).toHaveLength(1);
        expect(reply.errors![0]).toMatchObject({
          index: 1,
          op: 'create_tree',
          code: 'invalid-arguments',
        });
        expect(reply.errors![0]!.node).toBeUndefined();
      });

      it('a file with invalid JSON is invalid-arguments, without a node', async () => {
        const reply = await plan(ws.mcp, [
          ADD_CONTAINER,
          { op: 'create_tree', container: '$c', file: 'broken.json' },
        ]);
        expect(reply.valid).toBe(false);
        expect(reply.errors![0]).toMatchObject({ index: 1, code: 'invalid-arguments' });
        expect(reply.errors![0]!.node).toBeUndefined();
      });

      it('a file outside the roots fails with the path error of import_measured', async () => {
        const reply = await plan(ws.mcp, [
          ADD_CONTAINER,
          { op: 'create_tree', container: '$c', file: `${ws.base}/outside.json` },
        ]);
        expect(reply.valid).toBe(false);
        expect(reply.errors![0]).toMatchObject({ index: 1, code: 'outside-roots' });
        expect(reply.errors![0]!.node).toBeUndefined();
      });

      it('the problems of a file name the nodes as an inline tree does', async () => {
        const bad = { type: kit.root, children: [{ type: `${lib.id}/nope` }] };
        const inline = await plan(ws.mcp, withTree(bad));
        expect(inline.errors?.map((e) => [e.code, e.node])).toEqual([
          ['unknown-type', 'tree.children[0]'],
        ]);
      });
    });

    describe('the arguments', () => {
      const leaf = { type: kit.leaf };

      it('exactly one of `container` and `inside`', async () => {
        const both = await plan(ws.mcp, [
          ADD_CONTAINER,
          { op: 'create_tree', container: '$c', inside: '$c', tree: leaf },
        ]);
        const neither = await plan(ws.mcp, [
          ADD_CONTAINER,
          { op: 'create_tree', tree: leaf },
        ]);
        for (const reply of [both, neither]) {
          expect(reply.valid).toBe(false);
          expect(reply.errors).toHaveLength(1);
          expect(reply.errors![0]).toMatchObject({
            index: 1,
            op: 'create_tree',
            code: 'invalid-arguments',
          });
          expect(reply.errors![0]!.node).toBeUndefined();
        }
      });

      it('exactly one of `tree` and `file`', async () => {
        const both = await plan(ws.mcp, [
          ADD_CONTAINER,
          { op: 'create_tree', container: '$c', tree: leaf, file: 'tree.json' },
        ]);
        const neither = await plan(ws.mcp, [
          ADD_CONTAINER,
          { op: 'create_tree', container: '$c' },
        ]);
        for (const reply of [both, neither]) {
          expect(reply.valid).toBe(false);
          expect(reply.errors).toHaveLength(1);
          expect(reply.errors![0]).toMatchObject({
            index: 1,
            op: 'create_tree',
            code: 'invalid-arguments',
          });
          expect(reply.errors![0]!.node).toBeUndefined();
        }
      });

      it('a `ref` on a node names an existing instance and is refused at that node (decision 7 of #3609)', async () => {
        const reply = await plan(ws.mcp, [
          ADD_CONTAINER,
          tree_('$c', { type: kit.stack, children: [{ type: kit.leaf, ref: '$c' }] }),
        ]);
        expect(reply.valid).toBe(false);
        expect(reply.errors).toHaveLength(1);
        expect(reply.errors![0]).toMatchObject({
          index: 1,
          op: 'create_tree',
          node: 'tree.children[0]',
          code: 'invalid-arguments',
        });
        expect(reply.errors![0]!.message).toContain('update_tree');
      });

      it.each(['as', 'rect', 'near', 'anchor', 'page', 'source'])(
        'the key `%s` is refused by the schema, and the same call without it works',
        async (key) => {
          const operation = {
            op: 'create_tree',
            container: '$c',
            tree: leaf,
          };
          const control = await plan(ws.mcp, [ADD_CONTAINER, operation]);
          expect(control.valid).toBe(true);
          const refused = await rawCall(ws.mcp, 'plan_changes', {
            project: PROJECT,
            operations: [
              ADD_CONTAINER,
              {
                ...operation,
                [key]: key === 'rect' ? { x: 0, y: 0, width: 10, height: 10 } : '$x',
              },
            ],
          });
          expect(refused.isError).toBe(true);
          expect(refused.text).toContain(key);
        },
      );
    });
  },
);
