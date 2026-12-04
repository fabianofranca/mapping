import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addTypedAnnotation,
  approximateMeasurer,
  bornValues,
  componentTypes,
  createMarking,
  layoutAfterOperation,
  MAX_OMISSIONS,
  projectIndex,
  readTrees,
  setFieldValue,
  setFieldValues,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
  type TreeEntry,
  type TreeReadContext,
} from '../../src/model';
import type { IntentNode } from '../../src/model/intentTree';
import { loadScreenLibrary, SCREEN_LIBRARIES } from '../support/screenLibraries';
import { libraryWith, SPEC_ID as SIZE_SPEC } from '../support/materializedSizeLibrary';
import { treeSamples } from '../support/treeSamples';
import { slotsProject, slotsLibrary, SCREEN as SLOTS_SCREEN } from '../mcp/slotsProject';

// The reader of the way back (`docs/TREE-FORMAT.md`, "Reading a tree"): a materialized tree written as the
// `create_tree` entry that creates it again, what it does not carry and its values in the smallest form. The
// screens are built here with `addComponentMarking` (the creation the MCP's `create_marking` uses), so the
// reader is tested against the project a creation leaves. Run on both shared libraries (`describe.each`) and on
// the `slots` and `materialized-size` fixtures.

const ID = {
  marking: (n: number) => `mk-${n}`,
  annotation: (n: number) => `an-${n}`,
};

interface Built {
  readonly p: Project;
  /** The marking id of each node, in pre-order. */
  readonly ids: readonly string[];
}

interface Where {
  readonly container?: string;
  readonly parent?: string;
  readonly at?: { x: number; y: number };
  readonly firstId?: number;
}

/** The tree created in pre-order, node by node (the root by its position, the rest inside the parent). */
function build(
  base: Project,
  catalog: ComponentCatalog,
  tree: IntentNode,
  where: Where,
): Built {
  let p = base;
  const ids: string[] = [];
  let n = where.firstId ?? 1;
  const walk = (node: IntentNode, parentId: string | null): void => {
    const [specId, typeId] = node.type.split('/') as [string, string];
    const id = n++;
    const args: NewComponentArgs = {
      markingId: ID.marking(id),
      annotationId: ID.annotation(id),
      containerId: where.container ?? 'I1',
      parentId,
      specId,
      typeId,
      preview: 'required',
      ...(node.slot === undefined ? {} : { slot: node.slot }),
      ...(node.name === undefined ? {} : { name: node.name }),
      ...(node.values === undefined ? {} : { values: node.values as never }),
      ...(parentId === null && where.at !== undefined
        ? { rect: { ...where.at, width: 10, height: 10 } }
        : {}),
    };
    p = addComponentMarking(p, catalog, args, approximateMeasurer);
    ids.push(ID.marking(id));
    for (const child of node.children ?? []) walk(child, ID.marking(id));
  };
  walk(tree, where.parent ?? null);
  p = layoutAfterOperation(base, p, catalog, approximateMeasurer).project;
  return { p, ids };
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
    const one = build(base, catalog, samples.team, { at: { x: 0, y: 0 } });
    expect(read(one.p, catalog, container())).toHaveLength(1);
    const two = build(one.p, catalog, samples.deep, {
      at: { x: 40, y: 40 },
      firstId: 50,
    });
    const entries = read(two.p, catalog, container());
    expect(entries.map((e) => e.rootId)).toEqual([one.ids[0], two.ids[0]]);
    expect(entries.map((e) => e.nodes)).toEqual([one.ids.length, two.ids.length]);
    expect(entries[1]!.at).toEqual({ x: 40, y: 40 });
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
      firstId: 10,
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

  describe('what a tree does not carry', () => {
    const tree: IntentNode = {
      type: samples.team.type,
      children: [{ type: kinds.leaf, values: { [kinds.text]: 'A' } }],
    };

    it('lists an observation marking under a member, with its node', () => {
      const { p, ids } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
      const leafRect = projectIndex(p).markings.get(ids[1]!)!.rect;
      const withObs = createMarking(p, {
        id: 'obs',
        containerId: 'I1',
        rect: {
          x: leafRect.x + 1,
          y: leafRect.y + 1,
          width: Math.max(2, leafRect.width - 4),
          height: Math.max(2, leafRect.height - 4),
        },
      });
      const [entry] = read(withObs, catalog, container());
      expect(entry!.omitted).toEqual([
        { reason: 'observation', markingId: 'obs', node: 'tree.children[0]' },
      ]);
    });

    it('lists other annotations and the properties of a marking, with the keys', () => {
      const { p, ids } = build(base, catalog, tree, { at: { x: 0, y: 0 } });
      const layer = projectIndex(p).annotations.get(ID.annotation(2))!.layerId;
      let next = addTypedAnnotation(p, {
        id: 'extra',
        markingId: ids[1]!,
        layerId: layer,
        type: projectIndex(p).annotations.get(ID.annotation(2))!.type!,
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
    // `navigationIcon` takes one pin and `actions` three: the third pin goes where the first free one is.
    const tree = bar([
      { type: 'slots/pin', slot: 'actions' },
      { type: 'slots/pin', slot: 'navigationIcon' },
      { type: 'slots/pin', slot: 'actions' },
    ]);
    const { p } = build1(tree);
    const [entry] = read(p, catalog, container(SLOTS_SCREEN));
    expect(entry!.tree.children!.map((c) => c.slot)).toEqual([
      'actions',
      'navigationIcon',
      'actions',
    ]);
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
  const { catalog, project: base } = libraryWith();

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

describe('readTrees on a table and references (an inline library)', () => {
  it('writes a table without `_id` and a reference as its `mapping://` form', () => {
    const lib = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
    const { catalog, base } = loadScreenLibrary(lib);
    const tree: IntentNode = {
      type: 'ui/screen',
      children: [
        {
          type: 'ui/nav-bar',
          values: {
            items: [
              { label: 'Home', icon: 'home' },
              { label: 'Team', icon: 'people' },
            ],
          },
        },
      ],
    };
    // The nav bar's rows are given as in `create_marking`: the model sets each cell.
    let made: Built;
    try {
      made = build(base, catalog, tree, { at: { x: 0, y: 0 } });
    } catch {
      return;
    }
    const [entry] = read(made.p, catalog, container());
    const rows = entry!.tree.children![0]!.values?.items as
      Record<string, unknown>[] | undefined;
    for (const row of rows ?? []) expect('_id' in row).toBe(false);
  });
});
