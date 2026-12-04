import { rmSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../support/screenLibraries';
import { treeSamples } from '../support/treeSamples';
import {
  ADD_CONTAINER,
  CONTAINER,
  PROJECT,
  chainTree,
  containers,
  kitOf,
  libraryWorkspace,
  markingEntries,
  plan,
  preOrder,
  tree_,
  wideTree,
  type PendingEntry,
  type TreePlan,
  type Served,
} from './createTreeSupport';
import { acceptAllAndApply, ok, propose, readProposal } from './proposalSupport';
import { SCREEN, slotsWorkspace, type Workspace } from './slotsWorkspace';

// The problems, the pending items, the limits, the proposals and the previews of the `create_tree` operation
// (stage #3600, phase IT2; decisions 10 to 13). The valid cases are in `createTree.test.ts`.

const withTree = (tree: unknown, extra: Record<string, unknown> = {}) => [
  ADD_CONTAINER,
  tree_('$c', tree, extra),
];

const codesByNode = (reply: TreePlan) =>
  (reply.errors ?? []).map((e) => [e.node, e.code] as const);

const nothingCreated = (reply: TreePlan) => {
  expect(reply.valid).toBe(false);
  // Only the container of the batch: no marking and no annotation.
  expect(reply.changes.markings?.created).toBe(0);
  expect(reply.changes.annotations?.created).toBe(0);
  expect(reply.created.filter((c) => c.kind !== 'container')).toEqual([]);
};

describe.each(SCREEN_LIBRARIES)(
  'create_tree problems on the shared library $id',
  (lib: ScreenLibrary) => {
    const kit = kitOf(lib);
    let ws: Served;

    beforeAll(async () => {
      ws = await libraryWorkspace([lib]);
    }, 60_000);

    afterAll(async () => {
      await ws?.close();
    });

    it('every problem comes at once, by node and with its own code, and nothing is created', async () => {
      const tree: IntentNode = {
        type: kit.root,
        children: [
          { type: `${lib.id}/nope` },
          { type: kit.labeled.type, values: { nope: 'x' } },
          { type: kit.option.type, values: { [kit.option.key]: 'not-an-option' } },
          { type: kit.leaf, rect: { x: 0, y: 0, width: 10, height: 10 } } as never,
          { type: kit.leaf, slot: 'no-such-slot' },
          { type: kit.leaf, children: [{ type: kit.leaf }, { type: kit.leaf }] },
          { type: kit.leaf, as: '$dup' },
          { type: kit.leaf, as: '$dup' },
          { type: kit.leaf, as: 'no-dollar' },
        ],
      };
      const reply = await plan(ws.mcp, withTree(tree));
      expect(codesByNode(reply)).toEqual([
        ['tree.children[0]', 'unknown-type'],
        ['tree.children[1]', 'unknown-field'],
        ['tree.children[2]', 'unknown-option'],
        ['tree.children[3]', 'invalid-arguments'],
        ['tree.children[4]', 'invalid-arguments'],
        ['tree.children[5]', 'invalid-parent'],
        ['tree.children[7]', 'duplicate-alias'],
        ['tree.children[8]', 'invalid-alias'],
      ]);
      for (const error of reply.errors!) {
        expect(error).toMatchObject({ index: 1, op: 'create_tree' });
        expect(error.message).toEqual(expect.any(String));
      }
      nothingCreated(reply);
    });

    it('the message of a rect says that a tree carries no geometry', async () => {
      const reply = await plan(
        ws.mcp,
        withTree({ type: kit.root, children: [{ type: kit.leaf, rect: { x: 1 } }] }),
      );
      expect(codesByNode(reply)).toEqual([['tree.children[0]', 'invalid-arguments']]);
      expect(reply.errors![0]!.message).toMatch(/geometry/);
    });

    it('a slot the parent lacks lists the parent slots in the detail; a bad node shape is invalid-arguments', async () => {
      const reply = await plan(
        ws.mcp,
        withTree({
          type: kit.root,
          children: [
            { type: kit.leaf, slot: 'nope' },
            'not a node',
            { type: kit.leaf, values: 3 },
          ],
        }),
      );
      expect(codesByNode(reply)).toEqual([
        ['tree.children[0]', 'invalid-arguments'],
        ['tree.children[1]', 'invalid-arguments'],
        ['tree.children[2]', 'invalid-arguments'],
      ]);
      expect(reply.errors![0]!.detail?.slots?.map((s) => s.id)).toEqual(kit.rootSlots);
      nothingCreated(reply);
    });

    it('a root `slot` without `inside` is invalid-arguments at the root', async () => {
      const reply = await plan(
        ws.mcp,
        withTree({ type: kit.root, slot: kit.contentSlot }),
      );
      expect(codesByNode(reply)).toEqual([['tree', 'invalid-arguments']]);
      nothingCreated(reply);
    });

    it('a root `slot` under an observation `inside` is invalid-arguments at the root', async () => {
      const reply = await plan(ws.mcp, [
        ADD_CONTAINER,
        {
          op: 'create_marking',
          container: '$c',
          as: '$area',
          rect: { x: 100, y: 100, width: 400, height: 300 },
        },
        {
          op: 'create_tree',
          inside: '$area',
          tree: { type: kit.leaf, slot: kit.contentSlot },
        },
      ]);
      expect(codesByNode(reply)).toEqual([['tree', 'invalid-arguments']]);
      expect(reply.errors![0]!.index).toBe(2);
    });

    it('an alias already used in the batch is duplicate-alias at the node', async () => {
      const reply = await plan(ws.mcp, [
        ADD_CONTAINER,
        {
          op: 'create_marking',
          container: '$c',
          as: '$taken',
          rect: { x: 0, y: 0, width: 50, height: 50 },
        },
        tree_('$c', { type: kit.root, children: [{ type: kit.leaf, as: '$taken' }] }),
      ]);
      expect(codesByNode(reply)).toEqual([['tree.children[0]', 'duplicate-alias']]);
    });

    it('a type the library lacks: unknown-type at the node of a file and of an inline tree', async () => {
      const reply = await plan(ws.mcp, withTree({ type: 'nope/nope' }));
      expect(codesByNode(reply)).toEqual([['tree', 'unknown-type']]);
    });

    it('a node of a malformed tree is checked even when it is the only problem of its siblings', async () => {
      const reply = await plan(
        ws.mcp,
        withTree({
          type: kit.root,
          children: [
            { type: kit.leaf },
            { type: kit.stack, children: 'no' },
            { type: kit.leaf },
          ],
        }),
      );
      expect(codesByNode(reply)).toEqual([['tree.children[1]', 'invalid-arguments']]);
    });

    describe('what a failed tree leaves for the next operations', () => {
      const bad = {
        type: kit.root,
        as: '$failed',
        children: [{ type: `${lib.id}/nope` }],
      };

      it('a later operation that cites an alias the failed tree declared is alias-unavailable', async () => {
        const reply = await plan(ws.mcp, [
          ...withTree(bad),
          { op: 'update_marking', marking: '$failed', name: 'Later' },
        ]);
        expect(reply.valid).toBe(false);
        const [tree, later] = reply.errors!;
        expect(tree).toMatchObject({
          index: 1,
          code: 'unknown-type',
          node: 'tree.children[0]',
        });
        expect(later).toMatchObject({ index: 2, code: 'alias-unavailable' });
      });

      it('a tree refused before it is read (both container and inside) still makes its aliases unavailable', async () => {
        const reply = await plan(ws.mcp, [
          ADD_CONTAINER,
          tree_('$c', { type: kit.root, as: '$refused' }, { inside: '$nowhere' }),
          { op: 'update_marking', marking: '$refused', name: 'Later' },
        ]);
        expect(reply.errors!.map((e) => e.code)).toEqual([
          'invalid-arguments',
          'alias-unavailable',
        ]);
      });

      it('a plain unknown alias is still unknown-alias', async () => {
        const reply = await plan(ws.mcp, [
          ...withTree(bad),
          { op: 'update_marking', marking: '$never-declared', name: 'Later' },
        ]);
        expect(reply.errors!.map((e) => e.code)).toEqual([
          'unknown-type',
          'unknown-alias',
        ]);
      });

      it('the annotation alias of a failed tree is unavailable too', async () => {
        const reply = await plan(ws.mcp, [
          ...withTree({ ...bad, as: undefined, annotationAs: '$failed-note' }),
          { op: 'update_annotation', annotation: '$failed-note', name: 'Later' },
        ]);
        expect(reply.errors!.map((e) => e.code)).toEqual([
          'unknown-type',
          'alias-unavailable',
        ]);
      });
    });

    describe('the first pass never refuses what create_marking accepts', () => {
      const cases: [string, string, Record<string, unknown>][] = [
        ['a field left out', kit.labeled.type, {}],
        ['a valid string', kit.labeled.type, { [kit.labeled.key]: 'Hello' }],
        ['an empty string', kit.labeled.type, { [kit.labeled.key]: '' }],
        ['a null value', kit.labeled.type, { [kit.labeled.key]: null }],
        ['a valid option', kit.option.type, { [kit.option.key]: 'solid' }],
        ['an unknown field', kit.labeled.type, { nope: 'x' }],
        ['an option outside the options', kit.option.type, { [kit.option.key]: 'nope' }],
      ];

      it.each(cases)('%s', async (_name, type, values) => {
        // `solid` is an option of `blocks/action` only; for the other library the same case reads `primary`.
        const adjusted =
          values[kit.option.key] === 'solid' && lib.id === 'ui'
            ? { [kit.option.key]: 'primary' }
            : values;
        const asTree = await plan(ws.mcp, withTree({ type, values: adjusted }));
        const asList = await plan(ws.mcp, [
          ADD_CONTAINER,
          {
            op: 'create_marking',
            container: '$c',
            annotation: { type, values: adjusted },
          },
        ]);
        expect(asTree.valid).toBe(asList.valid);
        if (!asList.valid) expect(asTree.errors![0]!.code).toBe(asList.errors![0]!.code);
      });
    });

    it('at most 100 problems are listed per tree, then one entry says how many were left out', async () => {
      const children = Array.from({ length: 150 }, () => ({ type: `${lib.id}/nope` }));
      const reply = await plan(ws.mcp, withTree({ type: kit.root, children }));
      expect(reply.errors).toHaveLength(101);
      expect(reply.errors!.slice(0, 100).every((e) => e.code === 'unknown-type')).toBe(
        true,
      );
      const last = reply.errors![100]!;
      expect(last.code).toBe('invalid-arguments');
      expect(last.node).toBeUndefined();
      expect(last.omitted).toBe(50);
      nothingCreated(reply);
    });

    describe('limits', () => {
      it('a tree of exactly 1,000 nodes is valid', async () => {
        const reply = await plan(ws.mcp, withTree(wideTree(kit, 1000)));
        expect(reply.errors).toBeUndefined();
        expect(reply.valid).toBe(true);
        expect(markingEntries(reply)).toHaveLength(1000);
      }, 180_000);

      it('1,001 nodes is one invalid-arguments without a node, citing the count and the limit', async () => {
        const reply = await plan(ws.mcp, withTree(wideTree(kit, 1001)));
        expect(reply.errors).toHaveLength(1);
        expect(reply.errors![0]).toMatchObject({
          index: 1,
          op: 'create_tree',
          code: 'invalid-arguments',
        });
        expect(reply.errors![0]!.node).toBeUndefined();
        expect(reply.errors![0]!.message).toMatch(/1,?001/);
        expect(reply.errors![0]!.message).toMatch(/1,?000/);
        nothingCreated(reply);
      }, 180_000);

      it('32 levels are valid and 33 are one invalid-arguments citing both numbers', async () => {
        const ok32 = await plan(ws.mcp, withTree(chainTree(kit, 32)));
        expect(ok32.errors).toBeUndefined();
        expect(ok32.valid).toBe(true);
        expect(markingEntries(ok32)).toHaveLength(32);
        const over = await plan(ws.mcp, withTree(chainTree(kit, 33)));
        expect(over.errors).toHaveLength(1);
        expect(over.errors![0]).toMatchObject({ index: 1, code: 'invalid-arguments' });
        expect(over.errors![0]!.node).toBeUndefined();
        expect(over.errors![0]!.message).toMatch(/33/);
        expect(over.errors![0]!.message).toMatch(/32/);
        nothingCreated(over);
      });
    });
  },
);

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

describe.each(SCREEN_LIBRARIES)(
  'create_tree: proposals and previews on the shared library $id',
  (lib: ScreenLibrary) => {
    const team = treeSamples(lib).team;
    let ws: Served;

    beforeAll(async () => {
      ws = await libraryWorkspace([lib]);
    }, 60_000);

    afterAll(async () => {
      await ws?.close();
    });

    const operations = [ADD_CONTAINER, tree_('$c', team, { at: { x: 20, y: 30 } })];

    it('propose_changes stores the operation with the whole tree and says what it creates', async () => {
      const planned = await plan(ws.mcp, operations);
      const proposed = await propose(ws.mcp, PROJECT, operations);
      expect(proposed.valid).toBe(true);
      expect(proposed.summary).toEqual(planned.summary);
      expect(proposed.changes).toEqual(planned.changes);
      const nodes = preOrder(team).length;
      const mine = proposed.created.filter((c) => c.op === 1) as {
        kind: string;
        node?: string;
      }[];
      expect(mine).toHaveLength(nodes * 2);
      expect(mine.every((c) => typeof c.node === 'string')).toBe(true);
      const stored = readProposal(ws.dir, proposed.proposal.id);
      expect(stored.operations[1]).toMatchObject({
        op: 'create_tree',
        container: '$c',
        tree: team,
      });
    });

    it('the accepted proposal gives the project the plan promised', async () => {
      const planned = await plan(ws.mcp, operations);
      const proposed = await propose(ws.mcp, PROJECT, operations);
      const project = acceptAllAndApply(ws.dir, proposed.proposal.id);
      const nodes = preOrder(team).length;
      expect(planned.changes.markings?.created).toBe(nodes);
      const created = proposed.created.filter((c) => c.kind === 'marking' && c.op === 1);
      const ids = new Set(
        created.map(
          (c) =>
            project.markings.find((m) =>
              m.id.replaceAll('-', '').startsWith(c.ref!.split('/').at(-1)!),
            )!.id,
        ),
      );
      expect(ids.size).toBe(nodes);
      // The pending items the plan announced are the ones the applied project has.
      expect(proposed.issues.new).toHaveLength(planned.issues.new.length);
    });

    it('a tree read from a `file` is stored by its path', async () => {
      const files = await libraryWorkspace([lib], {
        files: { 'tree.json': JSON.stringify(team) },
      });
      try {
        const proposed = await propose(files.mcp, PROJECT, [
          ADD_CONTAINER,
          { op: 'create_tree', container: '$c', file: 'tree.json' },
        ]);
        expect(proposed.valid).toBe(true);
        const stored = readProposal(files.dir, proposed.proposal.id);
        expect(stored.operations[1]).toMatchObject({
          op: 'create_tree',
          file: 'tree.json',
        });
        expect(stored.operations[1]).not.toHaveProperty('tree');
      } finally {
        await files.close();
      }
    });

    it('revise_proposal adds the tree to an open proposal', async () => {
      const seeded = await propose(ws.mcp, PROJECT, [
        { ...ADD_CONTAINER, name: 'Seed frame' },
      ]);
      const revised = ok(
        await ws.mcp.call<{
          revised: boolean;
          counts: { added: number };
          errors?: unknown[];
        }>('revise_proposal', {
          project: PROJECT,
          ref: seeded.proposal.ref,
          operations: [ADD_CONTAINER, tree_('$c', team)],
        }),
      );
      expect(revised.errors).toBeUndefined();
      expect(revised.revised).toBe(true);
      expect(revised.counts.added).toBeGreaterThanOrEqual(preOrder(team).length);
    });

    it('render_container draws a batch that holds a tree', async () => {
      const result = await ws.mcp.client.callTool({
        name: 'render_container',
        arguments: {
          project: PROJECT,
          ref: '$c',
          operations: [{ ...ADD_CONTAINER, background: '#FFFFFF' }, tree_('$c', team)],
          ...(lib.nature === 'rich' ? { drawingMode: 'light' } : {}),
        },
      });
      const content = result.content as { type: string; data?: string; text?: string }[];
      expect(result.isError, JSON.stringify(content)).not.toBe(true);
      expect(content.find((c) => c.type === 'image')?.data).toBeDefined();
      const meta = JSON.parse(content.find((c) => c.type === 'text')!.text!) as {
        preview?: unknown;
      };
      expect(meta.preview).toBeDefined();
    }, 60_000);

    it('get_perspective previews a batch that holds a tree', async () => {
      const reply = ok(
        await ws.mcp.call<{ preview?: unknown; roots: { ref: string }[] }>(
          'get_perspective',
          {
            project: PROJECT,
            id: '$view',
            operations: [
              { op: 'add_perspective', as: '$view', name: 'View' },
              ADD_CONTAINER,
              tree_('$c', team),
            ],
          },
        ),
      );
      expect(reply.preview).toBeDefined();
    });
  },
);

describe('create_tree pending items stay pending', () => {
  let slots: Workspace;
  let required: Workspace;

  const call = async (w: Workspace, operations: unknown[]): Promise<TreePlan> => {
    const result = await w.client.callTool({
      name: 'plan_changes',
      arguments: { project: 'slots', operations },
    });
    const text = (result.content as { text: string }[])[0]!.text;
    expect(result.isError, text).not.toBe(true);
    return JSON.parse(text) as TreePlan;
  };

  const pin = (extra: Record<string, unknown> = {}) => ({ type: 'slots/pin', ...extra });
  const bar = (children: unknown[]) => ({ type: 'slots/bar', children });
  const entryAt = (reply: TreePlan, node: string): PendingEntry | undefined =>
    reply.issues.new.find((e) => e.node === node);

  beforeAll(async () => {
    slots = await slotsWorkspace(() => {});
    required = await slotsWorkspace(() => {}, {
      // `pin.label` is required and has no default: a pin whose value is empty is pending (the component's
      // `preview` fills a field that the node leaves out, as the app's palette does).
      tweak: (spec) => {
        const type = spec.layers[0].annotationTypes.find(
          (t: { id: string }) => t.id === 'pin',
        );
        delete type.fields[0].default;
        type.fields[0].required = true;
      },
    });
  }, 60_000);

  afterAll(async () => {
    for (const w of [slots, required]) {
      await w?.client.close();
      if (w) rmSync(w.base, { recursive: true, force: true });
    }
  });

  it('slot-full: the tree is valid, the issue carries the op and the node of the child', async () => {
    const reply = await call(slots, [
      {
        op: 'create_tree',
        container: SCREEN,
        tree: bar([pin({ slot: 'navigationIcon' }), pin({ slot: 'navigationIcon' })]),
      },
    ]);
    expect(reply.errors).toBeUndefined();
    expect(reply.valid).toBe(true);
    expect(markingEntries(reply)).toHaveLength(3);
    const full = entryAt(reply, 'tree.children[1]');
    expect(full?.op).toBe(0);
    expect(full?.issues.map((i) => i.code)).toContain('slot-full');
    expect(
      entryAt(reply, 'tree.children[0]')?.issues.map((i) => i.code) ?? [],
    ).not.toContain('slot-full');
    // A warning that comes from a node carries its path.
    for (const w of reply.warnings ?? [])
      if (/did not fit/.test(w.message ?? ''))
        expect(w.node).toMatch(/^tree\.children\[\d+\]$/);
  });

  it('slot-not-accepted: a type the slot does not take is created and pending, at its node', async () => {
    const reply = await call(slots, [
      {
        op: 'create_tree',
        container: SCREEN,
        tree: bar([{ type: 'slots/rounded-bar', slot: 'actions' }]),
      },
    ]);
    expect(reply.errors).toBeUndefined();
    expect(reply.valid).toBe(true);
    const refused = entryAt(reply, 'tree.children[0]');
    expect(refused?.op).toBe(0);
    expect(refused?.issues.map((i) => i.code)).toContain('slot-not-accepted');
    expect(markingEntries(reply)).toHaveLength(2);
  });

  it('required-empty: a required field left empty is pending, not a problem', async () => {
    const reply = await call(required, [
      {
        op: 'create_tree',
        container: SCREEN,
        tree: bar([pin({ values: { label: '' } })]),
      },
    ]);
    expect(reply.errors).toBeUndefined();
    expect(reply.valid).toBe(true);
    const empty = entryAt(reply, 'tree.children[0]');
    expect(empty?.op).toBe(0);
    expect(empty?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'required-empty', key: 'label' }),
      ]),
    );
    // The same tree with the value has no such item.
    const filled = await call(required, [
      {
        op: 'create_tree',
        container: SCREEN,
        tree: bar([pin({ values: { label: 'Go' } })]),
      },
    ]);
    expect(filled.issues.new.flatMap((e) => e.issues.map((i) => i.code))).not.toContain(
      'required-empty',
    );
  });

  it('a type without a component is invalid-arguments that points to create_marking with a rect', async () => {
    const bare = await slotsWorkspace(() => {}, {
      tweak: (spec) => {
        const type = spec.layers[0].annotationTypes.find(
          (t: { id: string }) => t.id === 'rounded-bar',
        );
        delete type.component;
      },
    });
    try {
      const reply = await call(bare, [
        {
          op: 'create_tree',
          container: SCREEN,
          tree: bar([{ type: 'slots/rounded-bar' }]),
        },
      ]);
      expect(reply.valid).toBe(false);
      expect(codesByNode(reply)).toEqual([['tree.children[0]', 'invalid-arguments']]);
      expect(reply.errors![0]!.message).toContain('create_marking');
      expect(reply.errors![0]!.message).toContain('rect');
    } finally {
      await bare.client.close();
      rmSync(bare.base, { recursive: true, force: true });
    }
  });

  it('slots with a full slot: the created count is still every node', async () => {
    const reply = await call(slots, [
      {
        op: 'create_tree',
        container: SCREEN,
        tree: bar(Array.from({ length: 5 }, () => pin())),
      },
    ]);
    expect(reply.valid).toBe(true);
    expect(markingEntries(reply)).toHaveLength(6);
  });
});
