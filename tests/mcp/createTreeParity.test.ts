import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectIssues } from '../../src/model';
import type { IntentNode } from '../../src/model/intentTree';
import { runBatch, type BatchIo, type BatchResult } from '../../mcp/batch';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../support/screenLibraries';
import { treeSamples } from '../support/treeSamples';
import {
  ADD_CONTAINER,
  PROJECT,
  kitOf,
  libraryWorkspace,
  preOrder,
  tree_,
  type Served,
} from './createTreeSupport';
import { SCREEN, slotsWorkspace, type Workspace } from './slotsWorkspace';

// Decision 9 of stage #3600: the project a valid tree leaves equals the one left by the list of `create_marking`
// operations in pre-order (the root with `container` and its position or `inside` and its `slot`; every other node
// `inside` its parent, with its `slot` and no size). Each case runs both batches through `runBatch` over the same
// loaded project and compares the project (ids normalized by creation order), the pending items and the warnings.
//
// Known difference, filtered below: the list's root needs a `rect` to start where the tree's root does (the
// tree's `at`), and the component's size is then ignored with a warning the tree's root never gets ("the root
// asks for no size"). That one warning, on the list's root only, is dropped from the comparison. The `node` that
// a tree's warning carries is not part of the comparison either: messages are compared.

interface Target {
  readonly container?: string;
  readonly at?: { readonly x: number; readonly y: number };
  readonly inside?: string;
}

const op = (value: Record<string, unknown>): Operation => value as unknown as Operation;

/** The list of `create_marking` operations that equals the tree, in pre-order, with the aliases `$<prefix>0`… */
function listOf(tree: IntentNode, target: Target, prefix: string): Operation[] {
  const out: Operation[] = [];
  const walk = (
    node: IntentNode,
    parentAlias: string | null,
    counter: { n: number },
  ): void => {
    const alias = `$${prefix}${counter.n++}`;
    out.push(
      op({
        op: 'create_marking',
        as: alias,
        ...(node.name === undefined ? {} : { name: node.name }),
        ...(parentAlias === null
          ? target.inside === undefined
            ? {
                container: target.container,
                rect: {
                  x: target.at?.x ?? 0,
                  y: target.at?.y ?? 0,
                  width: 100,
                  height: 100,
                },
              }
            : { inside: target.inside }
          : { inside: parentAlias }),
        ...(node.slot === undefined ? {} : { slot: node.slot }),
        annotation: {
          type: node.type,
          ...(node.values === undefined ? {} : { values: node.values }),
        },
      }),
    );
    for (const child of node.children ?? []) walk(child, alias, counter);
  };
  walk(tree, null, { n: 0 });
  return out;
}

const treeOp = (tree: IntentNode, target: Target): Operation =>
  op({
    op: 'create_tree',
    ...(target.container === undefined ? {} : { container: target.container }),
    ...(target.inside === undefined ? {} : { inside: target.inside }),
    ...(target.at === undefined ? {} : { at: target.at }),
    tree,
  });

const io = (): BatchIo => ({
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
});

/** Replaces every id the batch created (and its short code) by its creation index, in the whole value. */
function normalize(result: BatchResult, value: unknown): unknown {
  const counts = new Map<string, number>();
  let text = JSON.stringify(value);
  for (const item of result.created) {
    const n = (counts.get(item.kind) ?? 0) + 1;
    counts.set(item.kind, n);
    text = text.replaceAll(item.id, `<${item.kind}#${n}>`);
    text = text.replaceAll(
      item.id.replaceAll('-', '').slice(0, 8),
      `<${item.kind}#${n}:code>`,
    );
  }
  return JSON.parse(text) as unknown;
}

/** What the comparison reads of a run. */
function observe(result: BatchResult, droppedSizeWarnings: ReadonlySet<number>) {
  const pending = [...projectIssues(result.project).entries()].map(([id, issues]) => ({
    id,
    issues,
  }));
  const warnings = result.deprecations
    .filter((w) => !(droppedSizeWarnings.has(w.index) && /size/i.test(w.message)))
    // The note about a child that did not fit the slot is read against the parent as laid out at that moment: a list
    // gets a layout between its operations, a tree only one at the end (decision 14), and the final layout is the same.
    .filter((w) => !/did not fit in the slot/.test(w.message))
    .map((w) => `${w.code ?? 'deprecated-op'}|${w.message}`)
    .sort();
  return {
    errors: result.errors,
    project: normalize(result, result.project),
    pending: normalize(result, pending),
    warnings: normalize(result, warnings),
    createdKinds: result.created.map((c) => c.kind),
  };
}

interface Case {
  /** The operations that come before (a container, a first tree). */
  readonly before: Operation[];
  /** The tree operation(s) of the batch and the equivalent list. */
  readonly tree: Operation[];
  readonly list: Operation[];
  /** The indices of the list's root operations in `list`'s batch (their size warning is dropped). */
  readonly listRoots: number[];
}

async function compare(loaded: LoadedProject, c: Case): Promise<void> {
  const viaTree = await runBatch(loaded, [...c.before, ...c.tree], io());
  const viaList = await runBatch(loaded, [...c.before, ...c.list], io());
  expect(viaTree.errors, JSON.stringify(viaTree.errors)).toEqual([]);
  expect(viaList.errors, JSON.stringify(viaList.errors)).toEqual([]);
  const a = observe(viaTree, new Set());
  const b = observe(viaList, new Set(c.listRoots.map((i) => i + c.before.length)));
  expect(a.createdKinds).toEqual(b.createdKinds);
  expect(a.project).toEqual(b.project);
  expect(a.pending).toEqual(b.pending);
  expect(a.warnings).toEqual(b.warnings);
}

describe('the normalizer of the parity test', () => {
  let served: Served;
  let loaded: LoadedProject;
  const lib = SCREEN_LIBRARIES[0]!;
  const list = listOf(treeSamples(lib).team, { container: '$c' }, 'n');

  beforeAll(async () => {
    served = await libraryWorkspace([lib]);
    const roots = new Roots([join(served.base, 'root')]);
    loaded = await loadProject(roots, await findProject(roots, PROJECT));
  }, 60_000);

  afterAll(async () => {
    await served?.close();
  });

  it('two runs of the same list, with different random ids, normalize to the same project', async () => {
    const one = await runBatch(
      loaded,
      [ADD_CONTAINER as unknown as Operation, ...list],
      io(),
    );
    const two = await runBatch(
      loaded,
      [ADD_CONTAINER as unknown as Operation, ...list],
      io(),
    );
    expect(one.errors).toEqual([]);
    expect(one.project.markings.map((m) => m.id)).not.toEqual(
      two.project.markings.map((m) => m.id),
    );
    expect(observe(one, new Set()).project).toEqual(observe(two, new Set()).project);
  });
});

describe.each(SCREEN_LIBRARIES)(
  'a tree equals its list of create_marking operations on the shared library $id',
  (lib: ScreenLibrary) => {
    const kit = kitOf(lib);
    const samples = treeSamples(lib);
    let served: Served;
    let loaded: LoadedProject;
    const container = ADD_CONTAINER as unknown as Operation;

    beforeAll(async () => {
      served = await libraryWorkspace([lib]);
      const roots = new Roots([join(served.base, 'root')]);
      loaded = await loadProject(roots, await findProject(roots, PROJECT));
    }, 60_000);

    afterAll(async () => {
      await served?.close();
    });

    const sampleCases: [string, IntentNode][] = [
      ['team', samples.team],
      ['deep', samples.deep],
      ...(samples.named === undefined
        ? []
        : ([['named', samples.named]] as [string, IntentNode][])),
    ];

    it.each(sampleCases)('the %s sample, at the corner', async (_name, tree) => {
      const target = { container: '$c' };
      await compare(loaded, {
        before: [container],
        tree: [treeOp(tree, target)],
        list: listOf(tree, target, 'n'),
        listRoots: [0],
      });
    });

    it.each(sampleCases)('the %s sample, with `at`', async (_name, tree) => {
      const target = { container: '$c', at: { x: 40, y: 60 } };
      await compare(loaded, {
        before: [container],
        tree: [treeOp(tree, target)],
        list: listOf(tree, target, 'n'),
        listRoots: [0],
      });
    });

    it('named values, names and a table of nodes: the same names and values', async () => {
      const tree: IntentNode = {
        type: kit.root,
        name: 'Screen name',
        children: [
          {
            type: kit.labeled.type,
            name: 'Named button',
            values: { [kit.labeled.key]: 'Go' },
          },
          {
            type: kit.stack,
            name: null,
            children: [{ type: kit.leaf }, { type: kit.leaf, name: 'Rule' }],
          },
        ],
      };
      const target = { container: '$c' };
      await compare(loaded, {
        before: [container],
        tree: [treeOp(tree, target)],
        list: listOf(tree, target, 'n'),
        listRoots: [0],
      });
    });

    it('a tree `inside` an instance created earlier in the batch, with its slot', async () => {
      const first: IntentNode = { type: kit.root };
      const second: IntentNode = {
        type: kit.stack,
        slot: kit.contentSlot,
        children: [
          { type: kit.labeled.type, values: { [kit.labeled.key]: 'Go' } },
          { type: kit.leaf },
        ],
      };
      const target = { container: '$c' };
      await compare(loaded, {
        before: [container],
        tree: [
          treeOp({ ...first, as: '$n0' }, target),
          treeOp(second, { inside: '$n0' }),
        ],
        list: [...listOf(first, target, 'n'), ...listOf(second, { inside: '$n0' }, 'm')],
        listRoots: [0],
      });
    });

    it('two trees in one container: the creation rule gives the second the same parent as the list does', async () => {
      const target = { container: '$c' };
      await compare(loaded, {
        before: [container],
        tree: [
          treeOp(samples.team, target),
          treeOp(samples.deep, { ...target, at: { x: 10, y: 10 } }),
        ],
        list: [
          ...listOf(samples.team, target, 'n'),
          ...listOf(samples.deep, { ...target, at: { x: 10, y: 10 } }, 'm'),
        ],
        listRoots: [0, preOrder(samples.team).length],
      });
    });

    it('a tree `inside` an observation marking', async () => {
      const area = op({
        op: 'create_marking',
        container: '$c',
        as: '$area',
        rect: { x: 100, y: 100, width: 600, height: 500 },
      });
      const tree: IntentNode = {
        type: kit.stack,
        children: [{ type: kit.labeled.type, values: { [kit.labeled.key]: 'Hi' } }],
      };
      await compare(loaded, {
        before: [container, area],
        tree: [treeOp(tree, { inside: '$area' })],
        list: listOf(tree, { inside: '$area' }, 'n'),
        listRoots: [],
      });
    });

    it('the same tree given inline and through the batch is not changed by the batch (the input is not mutated)', async () => {
      const snapshot = JSON.stringify(samples.team);
      await runBatch(
        loaded,
        [container, tree_('$c', samples.team) as unknown as Operation],
        io(),
      );
      expect(JSON.stringify(samples.team)).toBe(snapshot);
    });
  },
);

describe('a tree equals its list on the fixture of the slots', () => {
  let ws: Workspace;
  let loaded: LoadedProject;

  beforeAll(async () => {
    ws = await slotsWorkspace((add) => {
      add('bar', 'bar', {
        name: 'bar',
        rect: { x: 100, y: 100, width: 360, height: 56 },
      });
      add('plain', 'pin', {
        name: 'plain',
        rect: { x: 100, y: 400, width: 24, height: 24 },
      });
    });
    const roots = new Roots([ws.base]);
    loaded = await loadProject(roots, await findProject(roots, 'slots'));
  }, 60_000);

  afterAll(async () => {
    await ws?.client.close();
    if (ws) rmSync(ws.base, { recursive: true, force: true });
  });

  const pin = (extra: Partial<IntentNode> = {}): IntentNode => ({
    type: 'slots/pin',
    ...extra,
  });
  const bar = (children: IntentNode[]): IntentNode => ({ type: 'slots/bar', children });
  const onScreen = { container: SCREEN, at: { x: 20, y: 30 } };

  it('a bar with a pin in each slot', async () => {
    const tree = bar([pin({ slot: 'navigationIcon' }), pin({ slot: 'actions' }), pin()]);
    await compare(loaded, {
      before: [],
      tree: [treeOp(tree, onScreen)],
      list: listOf(tree, onScreen, 'n'),
      listRoots: [0],
    });
  });

  it('a full slot: the second pin is slot-full in both', async () => {
    const tree = bar([pin({ slot: 'navigationIcon' }), pin({ slot: 'navigationIcon' })]);
    await compare(loaded, {
      before: [],
      tree: [treeOp(tree, onScreen)],
      list: listOf(tree, onScreen, 'n'),
      listRoots: [0],
    });
  });

  it('a slot that does not take the type: slot-not-accepted in both', async () => {
    const tree = bar([{ type: 'slots/rounded-bar', slot: 'actions' }, pin()]);
    await compare(loaded, {
      before: [],
      tree: [treeOp(tree, onScreen)],
      list: listOf(tree, onScreen, 'n'),
      listRoots: [0],
    });
  });

  it('more children than the slots take: the pending items are the list ones', async () => {
    const tree = bar(Array.from({ length: 6 }, () => pin()));
    await compare(loaded, {
      before: [],
      tree: [treeOp(tree, onScreen)],
      list: listOf(tree, onScreen, 'n'),
      listRoots: [0],
    });
  });

  it('a tree `inside` an existing instance that has slots, with the root `slot`', async () => {
    const tree = pin({ slot: 'actions' });
    await compare(loaded, {
      before: [],
      tree: [treeOp(tree, { inside: 'mk-bar' })],
      list: listOf(tree, { inside: 'mk-bar' }, 'n'),
      listRoots: [],
    });
  });

  it('a tree `inside` an existing instance, without a slot', async () => {
    const tree = pin();
    await compare(loaded, {
      before: [],
      tree: [treeOp(tree, { inside: 'mk-bar' })],
      list: listOf(tree, { inside: 'mk-bar' }, 'n'),
      listRoots: [],
    });
  });

  it('a tree `inside` an existing instance without slots is the same refusal in both', async () => {
    const tree = pin();
    const viaTree = await runBatch(loaded, [treeOp(tree, { inside: 'mk-plain' })], io());
    const viaList = await runBatch(
      loaded,
      listOf(tree, { inside: 'mk-plain' }, 'n'),
      io(),
    );
    expect(viaList.errors.map((e) => e.code)).toEqual(['invalid-parent']);
    expect(viaTree.errors.map((e) => e.code)).toEqual(['invalid-parent']);
    expect(viaTree.project).toEqual(loaded.project);
  });
});
