import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addTypedAnnotation,
  approximateMeasurer,
  bornValues,
  componentTypes,
  createMarking,
  MAX_OMISSIONS,
  projectIndex,
  readTrees,
  setFieldValue,
  setFieldValues,
  type ComponentCatalog,
  type Project,
  type TreeEntry,
  type TreeReadContext,
} from '../../src/model';
import type { IntentNode } from '../../src/model/intentTree';
import { loadScreenLibrary, SCREEN_LIBRARIES } from '../support/screenLibraries';
import { libraryWith, SPEC_ID as SIZE_SPEC } from '../support/materializedSizeLibrary';
import { createTreeIn } from '../support/treeHarness';
import { treeSamples } from '../support/treeSamples';
import { componentProject, testCatalog } from './componentFixtures';
import { slotsProject, slotsLibrary, SCREEN as SLOTS_SCREEN } from '../mcp/slotsProject';

// The reader of the way back (`docs/TREE-FORMAT.md`, "Reading a tree"): a materialized tree written as the
// `create_tree` entry that creates it again, what it does not carry and its values in the smallest form. The
// screens are built here with the model's tree creation (the one `create_tree` runs), so the reader is tested
// against the project a creation leaves. Run on both shared libraries (`describe.each`) and on
// the `slots` and `materialized-size` fixtures.

interface Built {
  readonly p: Project;
  /** The marking id of each node, in pre-order. */
  readonly ids: readonly string[];
}

interface Where {
  readonly container?: string;
  readonly parent?: string;
  readonly at?: { x: number; y: number };
}

/** The tree created by the model's own creation (the one `create_tree` runs), laid out as the batch does. */
function build(
  base: Project,
  catalog: ComponentCatalog,
  tree: IntentNode,
  where: Where,
): Built {
  const { project, created } = createTreeIn(catalog, base, {
    ...(where.parent === undefined
      ? { container: where.container ?? 'I1' }
      : { inside: where.parent }),
    ...(where.at === undefined ? {} : { at: where.at }),
    tree,
  });
  return { p: project, ids: created.map((c) => c.markingId) };
}

function contextOf(catalog: ComponentCatalog): TreeReadContext {
  return {
    catalog,
    measurer: approximateMeasurer,
    annotationRef: (id) => `mapping://t/a/${id}`,
  };
}

function read(
  p: Project,
  catalog: ComponentCatalog,
  target: Parameters<typeof readTrees>[2],
): TreeEntry[] {
  return readTrees(p, contextOf(catalog), target);
}

const container = (id = 'I1') => ({ kind: 'container', id }) as const;

const BY_LIBRARY = {
  ui: { leaf: 'ui/button', text: 'label', holder: 'ui/column' },
  blocks: { leaf: 'blocks/action', text: 'caption', holder: 'blocks/stack' },
} as const;

describe.each(SCREEN_LIBRARIES)('readTrees on the shared library $id', (lib) => {
  const { catalog, base } = loadScreenLibrary(lib);
  const samples = treeSamples(lib);
  const kinds = BY_LIBRARY[lib.id as keyof typeof BY_LIBRARY];
  const trees: [string, IntentNode][] = [
    ['team', samples.team],
    ['deep', samples.deep],
    ...(samples.named === undefined
      ? []
      : [['named', samples.named] as [string, IntentNode]]),
  ];

  it.each(trees)('reads the %s sample as it was written', (_name, tree) => {
    const { p } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
    const [entry, ...rest] = read(p, catalog, container());
    expect(rest).toEqual([]);
    expect(entry!.tree).toEqual(tree);
    expect(entry!.omitted).toEqual([]);
    expect(entry!.at).toEqual({ x: 0, y: 0 });
    expect(entry!.inside).toBeUndefined();
    expect(entry!.containerId).toBe('I1');
  });

  it('gives the born values of every type what a creation with no values stores', () => {
    for (const type of componentTypes(base, catalog)) {
      const typeId = type.typeId;
      const made = addComponentMarking(
        base,
        catalog,
        {
          markingId: 'mk-x',
          annotationId: 'an-x',
          containerId: 'I1',
          parentId: null,
          specId: type.specId,
          typeId,
          preview: 'required',
        },
        approximateMeasurer,
      );
      const stored = projectIndex(made).annotations.get('an-x')!.values;
      expect(bornValues(base, catalog, type.specId, typeId, 'I1'), typeId).toEqual(
        stored,
      );
    }
  });

  it('reads one tree and two trees of a container in the order of the markings', () => {
    // Two small roots one below the other: a root laid over another materialized marking goes inside it.
    const small = (text: string): IntentNode => ({
      type: kinds.holder,
      children: [{ type: kinds.leaf, values: { [kinds.text]: text } }],
    });
    const tall = {
      ...base,
      containers: base.containers.map((c) => ({ ...c, height: 3000 })),
    };
    const one = build(tall, catalog, small('A'), { at: { x: 0, y: 0 } });
    expect(read(one.p, catalog, container())).toHaveLength(1);
    const first = projectIndex(one.p).markings.get(one.ids[0]!)!.rect;
    const at = { x: first.x, y: first.y + first.height + 40 };
    const two = build(one.p, catalog, small('B'), { at });
    const entries = read(two.p, catalog, container());
    expect(entries.map((e) => e.rootId)).toEqual([one.ids[0], two.ids[0]]);
    expect(entries.map((e) => e.nodes)).toEqual([2, 2]);
    expect(entries[1]!.at).toEqual(at);
  });

  it('reads the subtree of a materialized marking that is not a root, inside its parent', () => {
    const { p, ids } = build(base, catalog, samples.team, { at: { x: 0, y: 0 } });
    // The second node is the bar; the column is the third node of pre-order after the bar.
    const column = ids[2]!;
    const [entry] = read(p, catalog, { kind: 'marking', id: column });
    expect(entry!.rootId).toBe(column);
    expect(entry!.inside).toBe(ids[0]);
    expect(entry!.at).toBeUndefined();
    expect(entry!.tree.type).toBe(samples.team.children![1]!.type);
    expect(entry!.paths['tree']).toBe(column);
  });

  it('reads the trees inside an observation marking, with `inside` and `at`', () => {
    let p = createMarking(base, {
      id: 'obs',
      containerId: 'I1',
      rect: { x: 100, y: 100, width: 600, height: 600 },
    });
    const made = build(p, catalog, samples.team, {
      parent: 'obs',
      at: { x: 120, y: 130 },
    });
    p = made.p;
    const [entry] = read(p, catalog, { kind: 'marking', id: 'obs' });
    expect(entry!.inside).toBe('obs');
    expect(entry!.at).toEqual({ x: 120, y: 130 });
    expect(entry!.tree).toEqual(samples.team);
    // The container lists the same tree.
    expect(read(p, catalog, container())[0]!.rootId).toBe(made.ids[0]);
  });

  it('writes the children in the stored order and `slot` only where placement would not pick it', () => {
    const tree: IntentNode = {
      type: samples.team.type,
      children: [
        { type: kinds.leaf, values: { [kinds.text]: 'A' } },
        { type: kinds.leaf, values: { [kinds.text]: 'B' } },
        { type: kinds.leaf, values: { [kinds.text]: 'C' } },
      ],
    };
    const { p } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
    const [entry] = read(p, catalog, container());
    expect(entry!.tree.children?.map((c) => c.values?.[kinds.text])).toEqual([
      'A',
      'B',
      'C',
    ]);
  });

  it('lists a stored empty value that a creation would fill as null, and a changed one as it is', () => {
    const tree: IntentNode = {
      type: samples.team.type,
      children: [{ type: kinds.leaf, values: { [kinds.text]: 'Go' } }],
    };
    const { p, ids } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
    const leaf = projectIndex(p).annotationsByMarking.get(ids[1]!)![0]!;
    const emptied = setFieldValue(p, leaf.id, kinds.text, null);
    const [entry] = read(emptied, catalog, container());
    expect(entry!.tree.children![0]!.values).toEqual({ [kinds.text]: null });
    const [same] = read(p, catalog, container());
    expect(same!.tree.children![0]!.values).toEqual({ [kinds.text]: 'Go' });
  });

  it('leaves `values` and `name` out when there is nothing to list', () => {
    const tree: IntentNode = {
      type: samples.team.type,
      children: [{ type: kinds.leaf }],
    };
    const { p } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
    const [entry] = read(p, catalog, container());
    const leaf = entry!.tree.children![0]!;
    expect(leaf).toEqual({ type: kinds.leaf });
    expect('values' in leaf).toBe(false);
    expect('name' in leaf).toBe(false);
    expect(entry!.tree.name).toBeUndefined();
  });

  it('writes a marking name', () => {
    const tree: IntentNode = { type: samples.team.type, name: 'Home' };
    const { p } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
    expect(read(p, catalog, container())[0]!.tree.name).toBe('Home');
  });

  it('records the paths and the omissions in pre-order, the descendants of a node before its next sibling', () => {
    const tree: IntentNode = {
      type: kinds.holder,
      children: [
        { type: kinds.holder, children: [{ type: kinds.leaf }] },
        { type: kinds.leaf },
      ],
    };
    const { p, ids } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
    // ids in pre-order: root, first holder, its leaf, the second child. Lock the last two: each is an omission.
    const locked = {
      ...p,
      markings: p.markings.map((m) =>
        m.id === ids[2] || m.id === ids[3] ? { ...m, locked: true } : m,
      ),
    };
    const [entry] = read(locked, catalog, container());
    expect(Object.values(entry!.paths)).toEqual(ids);
    expect(entry!.omitted.map((o) => o.markingId)).toEqual([ids[2], ids[3]]);
  });

  describe('what a tree does not carry', () => {
    const tree: IntentNode = {
      type: samples.team.type,
      children: [{ type: kinds.leaf, values: { [kinds.text]: 'A' } }],
    };

    it('lists an observation marking under a member, with its node', () => {
      const { p, ids } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
      const leafRect = projectIndex(p).markings.get(ids[1]!)!.rect;
      const made = createMarking(p, {
        id: 'obs',
        containerId: 'I1',
        rect: {
          x: leafRect.x + 1,
          y: leafRect.y + 1,
          width: Math.max(2, leafRect.width - 4),
          height: Math.max(2, leafRect.height - 4),
        },
      });
      // A project that came from outside can keep an observation marking under a member (its stored parent).
      const withObs = {
        ...made,
        markings: made.markings.map((m) =>
          m.id === 'obs' ? { ...m, parentId: ids[1]! } : m,
        ),
      };
      const [entry] = read(withObs, catalog, container());
      expect(entry!.omitted).toEqual([
        { reason: 'observation', markingId: 'obs', node: 'tree.children[0]' },
      ]);
    });

    it('lists other annotations and the properties of a marking, with the keys', () => {
      const { p, ids } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
      const own = projectIndex(p).annotationsByMarking.get(ids[1]!)![0]!;
      let next = addTypedAnnotation(p, {
        id: 'extra',
        markingId: ids[1]!,
        layerId: own.layerId,
        type: own.type!,
      });
      next = {
        ...next,
        markings: next.markings.map((m) =>
          m.id === ids[1] ? { ...m, locked: true, needsReview: true } : m,
        ),
      };
      const [entry] = read(next, catalog, container());
      expect(entry!.omitted).toEqual(
        expect.arrayContaining([
          { reason: 'annotations', markingId: ids[1], node: 'tree.children[0]' },
          {
            reason: 'properties',
            markingId: ids[1],
            node: 'tree.children[0]',
            keys: ['locked', 'needsReview'],
          },
        ]),
      );
      // The node is still in the tree, without them.
      expect(entry!.tree.children).toHaveLength(1);
    });

    it('lists an annotation name among the properties', () => {
      const { p, ids } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
      const named = {
        ...p,
        annotations: p.annotations.map((a) =>
          a.markingId === ids[1] ? { ...a, name: 'Primary' } : a,
        ),
      };
      const [entry] = read(named, catalog, container());
      expect(entry!.omitted).toEqual([
        {
          reason: 'properties',
          markingId: ids[1],
          node: 'tree.children[0]',
          keys: ['annotationName'],
        },
      ]);
    });

    it('caps the list at 50 and counts the rest', () => {
      const many: IntentNode = {
        type: samples.team.type,
        children: [
          {
            type: kinds.holder,
            children: Array.from({ length: 60 }, () => ({ type: kinds.leaf })),
          },
        ],
      };
      const { p, ids } = build(base, catalog, many, { at: { x: 0, y: 0 } });
      const locked = {
        ...p,
        markings: p.markings.map((m) =>
          ids.slice(2).includes(m.id) ? { ...m, locked: true } : m,
        ),
      };
      const [entry] = read(locked, catalog, container());
      expect(entry!.omitted).toHaveLength(MAX_OMISSIONS);
      expect(entry!.omittedMore).toBe(10);
    });
  });
});

describe('readTrees on the slots fixture', () => {
  const { catalog } = slotsLibrary();

  it('gives the born values of every slots type what a creation stores', () => {
    const empty = slotsProject(() => undefined);
    for (const type of componentTypes(empty, catalog)) {
      const made = slotsProject((add) => add('x', type.typeId, { preview: 'required' }));
      const stored = projectIndex(made).annotations.get('an-x')!.values;
      expect(
        bornValues(empty, catalog, type.specId, type.typeId, SLOTS_SCREEN),
        type.typeId,
      ).toEqual(stored);
    }
  });

  const bar = (children: IntentNode[]): IntentNode => ({
    type: 'slots/bar',
    children,
  });
  const build1 = (tree: IntentNode) =>
    build(
      slotsProject(() => {}),
      catalog,
      tree,
      {
        container: SLOTS_SCREEN,
        at: { x: 0, y: 0 },
      },
    );

  it('carries `slot` under a parent with several slots when placement would not pick it', () => {
    // The first pin would go to `navigationIcon`: two pins in `actions` both say so.
    const tree = bar([
      { type: 'slots/pin', slot: 'actions' },
      { type: 'slots/pin', slot: 'actions' },
    ]);
    const { p } = build1(tree);
    const [entry] = read(p, catalog, container(SLOTS_SCREEN));
    expect(entry!.tree.children!.map((c) => c.slot)).toEqual(['actions', 'actions']);
  });

  it('round-trips: the entry creates the same rectangles and reads back as the same tree', () => {
    const tree = bar([
      { type: 'slots/pin', slot: 'actions' },
      { type: 'slots/pin', slot: 'actions' },
    ]);
    const first = build1(tree);
    const [entry] = read(first.p, catalog, container(SLOTS_SCREEN));
    expect(entry!.omitted).toEqual([]);
    const again = build1(entry!.tree);
    expect(read(again.p, catalog, container(SLOTS_SCREEN))[0]!.tree).toEqual(entry!.tree);
    const rects = (b: { p: Project; ids: readonly string[] }) =>
      b.ids.map((id) => projectIndex(b.p).markings.get(id)!.rect);
    expect(rects(again)).toEqual(rects(first));
  });

  it('lists a child of a plain `none` slot as a position the tree does not carry', () => {
    const tree = bar([
      { type: 'slots/pin', slot: 'actions' },
      { type: 'slots/pin', slot: 'actions' },
      { type: 'slots/pin' },
    ]);
    const { p, ids } = build1(tree);
    const [entry] = read(p, catalog, container(SLOTS_SCREEN));
    expect(entry!.omitted).toEqual([
      { reason: 'position', markingId: ids[3], node: 'tree.children[2]' },
    ]);
    expect(entry!.tree.children).toHaveLength(3);
  });

  it('leaves `slot` out when placement picks it', () => {
    const tree = bar([{ type: 'slots/pin' }, { type: 'slots/pin' }]);
    const { p } = build1(tree);
    const [entry] = read(p, catalog, container(SLOTS_SCREEN));
    expect(entry!.tree.children!.map((c) => c.slot)).toEqual([undefined, undefined]);
  });

  it('carries the slot of a subtree read from inside a parent with several slots', () => {
    const { p, ids } = build1(bar([{ type: 'slots/pin', slot: 'actions' }]));
    const [entry] = read(p, catalog, { kind: 'marking', id: ids[1]! });
    expect(entry!.inside).toBe(ids[0]);
    expect(entry!.tree.slot).toBe('actions');
  });

  it('lists a child outside a slot of its parent, and its subtree stays out', () => {
    const { p, ids } = build1(bar([{ type: 'slots/pin', slot: 'actions' }]));
    const stale = {
      ...p,
      markings: p.markings.map((m) => (m.id === ids[1] ? { ...m, slot: 'gone' } : m)),
    };
    const [entry] = read(stale, catalog, container(SLOTS_SCREEN));
    expect(entry!.tree.children).toBeUndefined();
    expect(entry!.omitted).toEqual([
      { reason: 'outside-slot', markingId: ids[1], node: 'tree' },
    ]);
  });
});

describe('readTrees on the materialized-size fixture', () => {
  const { catalog, base } = libraryWith();

  it('lists a field that the creation writes from the size as a value of its own', () => {
    const { p, ids } = build(
      base,
      catalog,
      { type: `${SIZE_SPEC}/sized` },
      {
        at: { x: 0, y: 0 },
      },
    );
    const ann = projectIndex(p).annotationsByMarking.get(ids[0]!)![0]!;
    const sized = setFieldValues(p, ann.id, { w: 220, h: 90 });
    const [entry] = read(sized, catalog, container());
    expect(entry!.tree.values).toEqual({ w: 220, h: 90 });
  });
});

describe('readTrees on a table and references (the test library)', () => {
  const catalog = testCatalog();
  const base = componentProject();
  const tree: IntentNode = {
    type: 'test/column',
    children: [
      {
        type: 'test/text',
        values: { label: 'A', items: [{ name: 'One' }, { name: 'Two' }] },
      },
      { type: 'test/text', values: { label: 'B' } },
    ],
  };
  const annotationOf = (p: Project, markingId: string) =>
    projectIndex(p).annotationsByMarking.get(markingId)![0]!;

  it('writes a table without `_id`, as the creation took it', () => {
    const { p } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
    const [entry] = read(p, catalog, container());
    expect(entry!.tree).toEqual(tree);
    expect(entry!.omitted).toEqual([]);
  });

  it('writes a reference as its `mapping://` form and lists one that points inside the tree', () => {
    const { p, ids } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
    const inside = annotationOf(p, ids[1]!);
    const linked = setFieldValue(p, annotationOf(p, ids[2]!).id, 'target', {
      annotationId: inside.id,
      key: 'label',
    });
    const [entry] = read(linked, catalog, container());
    expect(entry!.tree.children![1]!.values).toEqual({
      label: 'B',
      target: { annotation: `mapping://t/a/${inside.id}`, key: 'label' },
    });
    expect(entry!.omitted).toEqual([
      {
        reason: 'reference',
        markingId: ids[2],
        node: 'tree.children[1]',
        keys: ['target'],
      },
    ]);
  });

  it('does not list a reference that points outside the tree', () => {
    const made = build(base, catalog, tree, { at: { x: 0, y: 0 } });
    const other = build(
      made.p,
      catalog,
      { type: 'test/text' },
      { at: { x: 600, y: 600 } },
    );
    const linked = setFieldValue(
      other.p,
      annotationOf(other.p, made.ids[2]!).id,
      'target',
      { annotationId: annotationOf(other.p, other.ids[0]!).id, key: 'label' },
    );
    const entry = read(linked, catalog, container()).find(
      (e) => e.rootId === made.ids[0],
    );
    expect(entry!.omitted).toEqual([]);
    expect(entry!.tree.children![1]!.values?.target).toEqual({
      annotation: `mapping://t/a/${annotationOf(other.p, other.ids[0]!).id}`,
      key: 'label',
    });
  });
});
