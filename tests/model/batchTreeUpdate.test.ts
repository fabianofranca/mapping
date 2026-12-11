import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addLayer,
  applyStyle,
  approximateMeasurer,
  createStyle,
  layoutAfterOperation,
  projectIndex,
  readTrees,
  setMarkingLocked,
  setMarkingSource,
  type ComponentCatalog,
  type Project,
  type TreeEntry,
} from '../../src/model';
import {
  updateBatchTree,
  updateBatchTreeSteps,
  type TreeUpdateOutcome,
} from '../../src/model/batchTreeUpdate';
import type { IntentNode } from '../../src/model/intentTree';
import { loadScreenLibrary, SCREEN_LIBRARIES } from '../support/screenLibraries';
import { harness, createTreeIn } from '../support/treeHarness';
import { treeSamples } from '../support/treeSamples';

// The tree update (`docs/TREE-FORMAT.md`, "Updating a tree"; decisions 9 to 18 of #3609): an edited tree applied to
// the subtree it was read from, matched by `ref`. Run on both shared libraries and their sample trees.

type Node = { -readonly [K in keyof IntentNode]: IntentNode[K] };

const KINDS = {
  ui: { leaf: 'ui/button', text: 'label' },
  blocks: { leaf: 'blocks/action', text: 'caption' },
} as const;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function readEntry(catalog: ComponentCatalog, p: Project, rootId: string): TreeEntry {
  const [entry] = readTrees(
    p,
    { catalog, measurer: approximateMeasurer, annotationRef: (id) => id },
    { kind: 'marking', id: rootId },
  );
  if (entry === undefined) throw new Error('no tree');
  return entry;
}

/** The tree with each node's `ref` taken from the entry's `paths` (what `get_tree` with `nodeRefs` writes). */
function withRefs(entry: TreeEntry): Node {
  const tree = clone(entry.tree) as Node;
  const walk = (node: Node, path: string): void => {
    node.ref = entry.paths[path]!;
    (node.children as Node[] | undefined)?.forEach((child, i) =>
      walk(child, `${path}.children[${i}]`),
    );
  };
  walk(tree, 'tree');
  return tree;
}

function withoutRefs(tree: Node): Node {
  const copy = clone(tree);
  const walk = (node: Node): void => {
    delete node.ref;
    (node.children as Node[] | undefined)?.forEach(walk);
  };
  walk(copy);
  return copy;
}

function kept(outcome: TreeUpdateOutcome) {
  if (!outcome.ok) {
    throw new Error(
      `the update was refused: ${JSON.stringify(outcome.problems, null, 1)}`,
    );
  }
  return outcome;
}

function refused(outcome: TreeUpdateOutcome) {
  if (outcome.ok) throw new Error('the update was applied');
  return outcome;
}

interface World {
  readonly catalog: ComponentCatalog;
  readonly base: Project;
  readonly project: Project;
  readonly rootId: string;
  readonly entry: TreeEntry;
}

function world(lib: (typeof SCREEN_LIBRARIES)[number], tree: IntentNode): World {
  const { catalog, base } = loadScreenLibrary(lib);
  const made = createTreeIn(catalog, base, { container: 'I1', tree });
  const rootId = made.created[0]!.markingId;
  return {
    catalog,
    base,
    project: made.project,
    rootId,
    entry: readEntry(catalog, made.project, rootId),
  };
}

/** `update_tree` followed by the layout the batch does after the operation. */
function update(w: World, tree: unknown, project: Project = w.project) {
  const h = harness(w.catalog, project);
  const outcome = updateBatchTree(h.ctx, project, { marking: w.rootId, tree });
  if (!outcome.ok) return { outcome, project: outcome.project };
  const laid = layoutAfterOperation(
    project,
    outcome.project,
    w.catalog,
    approximateMeasurer,
  );
  return { outcome, project: laid.project };
}

/** What `create_tree` of the same tree (without `ref`) reads back in an empty container of the same size. */
function viaCreate(w: World, tree: Node): IntentNode {
  const made = createTreeIn(w.catalog, w.base, {
    container: 'I1',
    tree: withoutRefs(tree),
  });
  return readEntry(w.catalog, made.project, made.created[0]!.markingId).tree;
}

describe.each(SCREEN_LIBRARIES)('updateBatchTree on the shared library $id', (lib) => {
  const samples = treeSamples(lib);
  const kinds = KINDS[lib.id as keyof typeof KINDS];
  const trees: [string, IntentNode][] = [
    ['team', samples.team],
    ['deep', samples.deep],
    ...(samples.named === undefined
      ? []
      : [['named', samples.named] as [string, IntentNode]]),
  ];

  describe('equality (a): the tree read with its refs updates nothing', () => {
    it.each(trees)('the %s sample', (_name, sample) => {
      const w = world(lib, sample);
      const { outcome, project } = update(w, withRefs(w.entry));
      const done = kept(outcome);
      expect(project).toEqual(w.project);
      expect(done.updated).toEqual([]);
      expect(done.created).toEqual([]);
      expect(done.removed).toEqual([]);
      expect(done.unchanged).toBe(w.entry.nodes);
    });
  });

  // Each edit changes the tree read with refs; the result must read back as `create_tree` of the same tree.
  const team = (tree: Node): { column: Node; last: Node } => {
    const column = tree.children![1] as Node;
    return { column, last: column.children!.at(-1) as Node };
  };
  const deep = (tree: Node): { stack: Node; tile: Node; strip: Node } => {
    const stack = tree.children![0] as Node;
    const tile = stack.children![0] as Node;
    return { stack, tile, strip: tile.children![0] as Node };
  };
  const edits: [string, 'team' | 'deep', (tree: Node) => void][] = [
    [
      'a value',
      'team',
      (t) => {
        team(t).last.values = { [kinds.text]: 'Invite people' };
      },
    ],
    [
      'a name',
      'team',
      (t) => {
        (team(t).column.children![0] as Node).name = 'First';
      },
    ],
    [
      'a new child',
      'team',
      (t) => {
        (team(t).column.children as Node[]).push({
          type: kinds.leaf,
          values: { [kinds.text]: 'More' },
        });
      },
    ],
    [
      'a new child in the middle',
      'team',
      (t) => {
        (team(t).column.children as Node[]).splice(1, 0, {
          type: kinds.leaf,
          values: { [kinds.text]: 'Between' },
        });
      },
    ],
    [
      'a removed child',
      'team',
      (t) => {
        (team(t).column.children as Node[]).splice(1, 1);
      },
    ],
    [
      'two siblings swapped',
      'team',
      (t) => {
        const kids = team(t).column.children as Node[];
        [kids[1], kids[2]] = [kids[2]!, kids[1]!];
      },
    ],
    [
      'a child moved to another parent node',
      'deep',
      (t) => {
        const { stack, strip } = deep(t);
        (stack.children as Node[]).push((strip.children as Node[]).pop()!);
      },
    ],
    [
      'a child moved to another parent node, first',
      'deep',
      (t) => {
        const { stack, strip } = deep(t);
        (stack.children as Node[]).unshift((strip.children as Node[]).pop()!);
      },
    ],
    [
      'an inversion: a member under one of its former descendants',
      'deep',
      (t) => {
        const { stack, tile, strip } = deep(t);
        // pane > stack > tile > strip becomes pane > tile > stack > strip
        tile.children = [stack];
        stack.children = [strip];
        t.children = [tile];
      },
    ],
  ];

  it.each(edits)(
    '%s reads back as create_tree of the same tree',
    (_name, which, edit) => {
      const w = world(lib, samples[which]);
      const tree = withRefs(w.entry);
      edit(tree);
      const { outcome, project } = update(w, tree);
      const done = kept(outcome);
      expect(readEntry(w.catalog, project, w.rootId).tree).toEqual(viaCreate(w, tree));
      // equality (c): every cited member keeps its marking and annotation ids
      const index = projectIndex(project);
      const cited: string[] = [];
      const walk = (node: Node): void => {
        if (node.ref !== undefined) cited.push(node.ref);
        (node.children as Node[] | undefined)?.forEach(walk);
      };
      walk(tree);
      for (const id of cited) {
        expect(index.markings.has(id)).toBe(true);
        const before = projectIndex(w.project).annotationsByMarking.get(id)!;
        const after = index.annotationsByMarking.get(id)!;
        expect(after.map((a) => a.id)).toEqual(before.map((a) => a.id));
      }
      expect(
        done.updated.length + done.created.length + done.removed.length,
      ).toBeGreaterThan(0);
    },
  );

  describe('the report', () => {
    it('lists what changed per node, and the created and the removed', () => {
      const w = world(lib, samples.team);
      const tree = withRefs(w.entry);
      const { column, last } = team(tree);
      last.values = { [kinds.text]: 'Invite people' };
      (column.children as Node[]).splice(1, 1);
      (column.children as Node[]).push({ type: kinds.leaf });
      const done = kept(update(w, tree).outcome);
      expect(done.created.map((c) => c.node)).toEqual([
        `tree.children[1].children[${column.children!.length - 1}]`,
      ]);
      expect(done.removed).toHaveLength(1);
      expect(done.removed[0]!).toMatchObject({ descendants: 0, omitted: 0 });
      const text = done.updated.find((u) => u.changed.includes(`values.${kinds.text}`));
      expect(text).toBeDefined();
      expect(done.unchanged + done.updated.length).toBe(w.entry.nodes - 1);
    });

    it('reports a swap as a change of position of both siblings', () => {
      const w = world(lib, samples.team);
      const tree = withRefs(w.entry);
      const kids = team(tree).column.children as Node[];
      [kids[1], kids[2]] = [kids[2]!, kids[1]!];
      const done = kept(update(w, tree).outcome);
      expect(
        done.updated
          .filter((u) => u.changed.includes('position'))
          .map((u) => u.markingId),
      ).toEqual(expect.arrayContaining([kids[0]!.ref!.length > 0 ? kids[1]!.ref! : '']));
      expect(done.updated.every((u) => u.changed.every((c) => c === 'position'))).toBe(
        true,
      );
    });

    it('reports a move as a change of parent', () => {
      const w = world(lib, samples.deep);
      const tree = withRefs(w.entry);
      const { stack, strip } = deep(tree);
      const moved = (strip.children as Node[]).pop()!;
      (stack.children as Node[]).push(moved);
      const done = kept(update(w, tree).outcome);
      expect(done.updated.find((u) => u.markingId === moved.ref)?.changed).toContain(
        'parent',
      );
    });
  });

  describe('what a matched instance keeps (decision 11)', () => {
    it('keeps another annotation and a source', () => {
      const w = world(lib, samples.team);
      const leafId = w.entry.paths['tree.children[1].children[0]']!;
      let p = setMarkingSource(w.project, leafId, {
        system: 'figma',
        id: 'x',
        url: null,
      });
      p = addLayer(p, { id: 'FREE', name: 'Notes', color: '#336699' });
      p = addAnnotation(p, {
        id: 'EXTRA',
        markingId: leafId,
        layerId: 'FREE',
        name: 'Note',
      });
      const entry = readEntry(w.catalog, p, w.rootId);
      const tree = withRefs(entry);
      ((tree.children![1] as Node).children![0] as Node).name = 'Renamed';
      const { outcome, project } = update({ ...w, project: p }, tree, p);
      kept(outcome);
      const index = projectIndex(project);
      expect(index.markings.get(leafId)!.name).toBe('Renamed');
      expect(index.markings.get(leafId)!.source).toEqual({
        system: 'figma',
        id: 'x',
        url: null,
      });
      expect(index.annotations.get('EXTRA')?.name).toBe('Note');
    });

    it('a locked instance still moves in the structure and takes its values and name', () => {
      // The lock is on the geometry (as in `update_marking`): changing the parent inside one space refuses nothing.
      const w = world(lib, samples.deep);
      const copyId =
        w.entry.paths['tree.children[0].children[0].children[0].children[1]']!;
      const locked = setMarkingLocked(w.project, copyId, true);
      const tree = withRefs(readEntry(w.catalog, locked, w.rootId));
      const { stack, strip } = deep(tree);
      const moved = (strip.children as Node[]).pop()!;
      moved.name = 'Named';
      (stack.children as Node[]).push(moved);
      const { outcome, project } = update(w, tree, locked);
      const done = kept(outcome);
      const marking = projectIndex(project).markings.get(copyId)!;
      expect(marking.name).toBe('Named');
      expect(marking.locked).toBe(true);
      expect(done.updated.find((u) => u.markingId === copyId)?.changed).toEqual(
        expect.arrayContaining(['name', 'parent']),
      );
    });

    it('refuses to remove a locked instance, at the node of its parent', () => {
      const w = world(lib, samples.deep);
      const stripId = w.entry.paths['tree.children[0].children[0].children[0]']!;
      const locked = setMarkingLocked(w.project, stripId, true);
      const tree = withRefs(readEntry(w.catalog, locked, w.rootId));
      const { tile } = deep(tree);
      tile.children = [];
      const out = refused(update(w, tree, locked).outcome);
      expect(out.problems.map((p) => [p.node, p.code])).toEqual([
        ['tree.children[0].children[0]', 'locked'],
      ]);
      expect(out.project).toBe(locked);
    });
  });

  describe('decision 9: an uncited member goes with its descendants', () => {
    it('removes a branch, counts what went with it and keeps what the tree leaves out', () => {
      const w = world(lib, samples.deep);
      const tree = withRefs(w.entry);
      const { stack } = deep(tree);
      const dropped = (stack.children as Node[]).splice(0, 1)[0]!;
      const done = kept(update(w, tree).outcome);
      expect(done.removed).toHaveLength(1);
      expect(done.removed[0]!.markingId).toBe(dropped.ref);
      // tile > strip > [tag, copy]: three markings below it
      expect(done.removed[0]!.descendants).toBe(3);
      const ids = new Set(projectIndex(update(w, tree).project).markings.keys());
      expect(ids.has(dropped.ref!)).toBe(false);
    });

    it('moves a cited descendant out of a removed member before it goes', () => {
      const w = world(lib, samples.deep);
      const tree = withRefs(w.entry);
      const { stack, tile, strip } = deep(tree);
      // the tile and the strip are dropped, but the strip's second child is cited under the stack
      const kept2 = (strip.children as Node[]).pop()!;
      stack.children = [kept2];
      void tile;
      const done = kept(update(w, tree).outcome);
      expect(done.removed.map((r) => r.markingId)).toEqual([tile.ref]);
      // the strip and its first child go with the tile; the moved child does not count
      expect(done.removed[0]!.descendants).toBe(2);
      const result = update(w, tree).project;
      expect(projectIndex(result).markings.has(kept2.ref!)).toBe(true);
      expect(projectIndex(result).markings.has(strip.ref!)).toBe(false);
    });
  });

  describe('decision 14: the problems, by node, with the project unchanged', () => {
    it('lists every problem at once', () => {
      const w = world(lib, samples.team);
      const tree = withRefs(w.entry);
      const kids = team(tree).column.children as Node[];
      kids[0]!.ref = 'no-such-marking';
      kids[1]!.ref = kids[2]!.ref;
      kids[3]!.type = kinds.leaf === 'ui/button' ? 'ui/avatar' : 'blocks/tag';
      (tree.children![0] as Node).values = { nope: 1 };
      const out = refused(update(w, tree).outcome);
      const byNode = new Map(out.problems.map((p) => [p.node, p]));
      expect(byNode.get('tree.children[1].children[0]')?.code).toBe('not-found');
      expect(byNode.get('tree.children[1].children[2]')?.code).toBe('invalid-arguments');
      expect(byNode.get('tree.children[1].children[2]')?.message).toContain(
        'already cited',
      );
      expect(byNode.get('tree.children[1].children[3]')?.message).toContain(
        'a matched instance keeps its type',
      );
      expect(byNode.get('tree.children[0]')?.code).toBe('unknown-field');
      expect(out.project).toBe(w.project);
    });

    it('refuses a ref outside the subtree and a root ref that is not the marking', () => {
      const w = world(lib, samples.team);
      const tree = withRefs(w.entry);
      const kids = team(tree).column.children as Node[];
      kids[0]!.ref = w.rootId;
      const out = refused(update(w, tree).outcome);
      expect(out.problems[0]!.node).toBe('tree.children[1].children[0]');
      expect(out.problems[0]!.message).toContain('already cited');
      tree.ref = w.entry.paths['tree.children[0]']!;
      const out2 = refused(update(w, tree).outcome);
      expect(out2.problems.some((p) => p.node === 'tree' && /root/.test(p.message))).toBe(
        true,
      );
    });

    it('refuses a root marking that is not a component instance', () => {
      const w = world(lib, samples.team);
      const out = refused(
        updateBatchTree(harness(w.catalog, w.project).ctx, w.project, {
          marking: 'I1',
          tree: samples.team,
        }),
      );
      expect(out.problems[0]!.code).toBe('not-found');
    });

    it('is cancellable between nodes and leaves the project as given', () => {
      const w = world(lib, samples.team);
      const tree = withRefs(w.entry);
      tree.as = '$root';
      (team(tree).last as Node).name = 'X';
      const h = harness(w.catalog, w.project);
      const steps = updateBatchTreeSteps(h.ctx, w.project, {
        marking: w.rootId,
        tree,
      });
      const first = steps.next();
      expect(first.done).toBe(false);
      expect(h.aliases.has('$root')).toBe(true);
      steps.return({ ok: false, project: w.project, problems: [], omitted: 0 });
      expect(h.aliases.has('$root')).toBe(false);
    });
  });

  it('refuses a child that cites the root when the root leaves its `ref` out', () => {
    const w = world(lib, samples.team);
    const tree = withRefs(w.entry);
    delete tree.ref;
    (tree.children![0] as Node).ref = w.rootId;
    const out = refused(update(w, tree).outcome);
    expect(out.problems.map((p) => [p.node, p.code])).toEqual([
      ['tree.children[0]', 'invalid-arguments'],
    ]);
    expect(out.problems[0]!.message).toContain('already cited');
  });

  it('refuses a `slot` on a root that has no stored parent', () => {
    const w = world(lib, samples.team);
    const tree = withRefs(w.entry);
    tree.slot = 'content';
    const out = refused(update(w, tree).outcome);
    expect(out.problems.map((p) => [p.node, p.code])).toEqual([
      ['tree', 'invalid-arguments'],
    ]);
  });

  describe('aliases', () => {
    it('defines the alias of a matched node and of a new one', () => {
      const w = world(lib, samples.team);
      const tree = withRefs(w.entry);
      tree.as = '$root';
      (team(tree).column.children as Node[]).push({ type: kinds.leaf, as: '$fresh' });
      const h = harness(w.catalog, w.project);
      const done = kept(updateBatchTree(h.ctx, w.project, { marking: w.rootId, tree }));
      expect(h.aliases.get('$root')).toEqual({ kind: 'marking', id: w.rootId });
      expect(h.aliases.get('$fresh')?.id).toBe(done.created[0]!.markingId);
    });

    it('takes the aliases back when the update has a problem', () => {
      const w = world(lib, samples.team);
      const tree = withRefs(w.entry);
      tree.as = '$root';
      (team(tree).column.children as Node[])[0]!.ref = 'no-such-marking';
      const h = harness(w.catalog, w.project);
      refused(updateBatchTree(h.ctx, w.project, { marking: w.rootId, tree }));
      expect(h.aliases.has('$root')).toBe(false);
    });
  });
});

describe('decision 10: the node is the whole instance', () => {
  const ui = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;

  it('leaves a field the node leaves out at the value a creation gives, and a name out at none', () => {
    const w = world(ui, {
      type: 'ui/screen',
      children: [
        { type: 'ui/button', name: 'Keep', values: { label: 'Go', variant: 'ghost' } },
      ],
    });
    const tree = withRefs(w.entry);
    const button = tree.children![0] as Node;
    delete button.name;
    button.values = { label: 'Go' };
    const { outcome, project } = update(w, tree);
    const done = kept(outcome);
    const id = w.entry.paths['tree.children[0]']!;
    expect(projectIndex(project).markings.get(id)!.name).toBeNull();
    expect(done.updated[0]!.changed).toEqual(expect.arrayContaining(['name']));
    const read = readEntry(w.catalog, project, w.rootId).tree.children![0]!;
    expect(read.values).toEqual(viaCreate(w, tree).children![0]!.values);
  });

  it('keeps a linked style field stored empty and linked', () => {
    const { catalog, base } = loadScreenLibrary(ui);
    const made = createTreeIn(catalog, base, {
      container: 'I1',
      tree: { type: 'ui/screen', children: [{ type: 'ui/button' }] },
    });
    const buttonId = made.created[1]!.markingId;
    const annotationId = made.created[1]!.annotationId!;
    let p = createStyle(made.project, {
      id: 'STYLE1',
      type: { specId: 'ui', typeId: 'button' },
      name: 'Loud',
      values: { variant: 'secondary' },
    });
    p = applyStyle(p, annotationId, 'STYLE1');
    const stored = projectIndex(p).annotations.get(annotationId)!.values?.variant;
    const entry = readEntry(catalog, p, made.created[0]!.markingId);
    const tree = withRefs(entry);
    const w: World = {
      catalog,
      base,
      project: p,
      rootId: made.created[0]!.markingId,
      entry,
    };
    const { outcome, project } = update(w, tree, p);
    const done = kept(outcome);
    expect(done.updated).toEqual([]);
    expect(projectIndex(project).annotations.get(annotationId)!.values?.variant).toEqual(
      stored,
    );
    expect(projectIndex(project).markings.has(buttonId)).toBe(true);
  });

  it('keeps every row id of a table edited in one cell, and gives a row at the end a new one', () => {
    const rows = [{ label: 'Home' }, { label: 'Search' }, { label: 'Profile' }];
    const w = world(ui, {
      type: 'ui/screen',
      children: [{ type: 'ui/nav-bar', values: { items: rows, active: 1 } }],
    });
    const barId = w.entry.paths['tree.children[0]']!;
    const annotationId = projectIndex(w.project).annotationsByMarking.get(barId)![0]!.id;
    const ids = (p: Project) =>
      (
        projectIndex(p).annotations.get(annotationId)!.values!.items as { _id: string }[]
      ).map((r) => r._id);
    const before = ids(w.project);
    const tree = withRefs(w.entry);
    const nav = tree.children![0] as Node;
    nav.values = {
      ...nav.values,
      items: [{ label: 'Home' }, { label: 'Find' }, { label: 'Profile' }],
    };
    const first = update(w, tree);
    expect(ids(kept(first.outcome) && first.project)).toEqual(before);
    nav.values = {
      ...nav.values,
      items: [...rows, { label: 'More' }],
    };
    const second = update(w, tree);
    kept(second.outcome);
    expect(ids(second.project).slice(0, 3)).toEqual(before);
    expect(ids(second.project)).toHaveLength(4);
    expect(before).not.toContain(ids(second.project)[3]);
  });
});

describe('slots of a parent with several (decisions 13)', () => {
  const ui = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
  const screen: IntentNode = {
    type: 'ui/screen',
    children: [
      { type: 'ui/app-bar', values: { title: 'Team' } },
      { type: 'ui/column', children: [{ type: 'ui/button', values: { label: 'Go' } }] },
    ],
  };

  it('a new child takes the slot a creation would pick, and a swap keeps every slot', () => {
    const w = world(ui, screen);
    const tree = withRefs(w.entry);
    const kids = tree.children as Node[];
    kids.push({ type: 'ui/nav-bar', values: { items: [{ label: 'Home' }], active: 1 } });
    [kids[0], kids[1]] = [kids[1]!, kids[0]!];
    const { outcome, project } = update(w, tree);
    kept(outcome);
    expect(readEntry(w.catalog, project, w.rootId).tree).toEqual(viaCreate(w, tree));
    const nav = [...projectIndex(project).markings.values()].find(
      (m) => m.parentId === w.rootId && m.slot === 'bottom',
    );
    expect(nav).toBeDefined();
  });

  it('moves a child to another slot of the same parent', () => {
    const w = world(ui, screen);
    const tree = withRefs(w.entry);
    const column = (tree.children as Node[])[1]!;
    const button = (column.children as Node[]).pop()!;
    delete column.children;
    (tree.children as Node[]).push({ ...button, slot: 'content' });
    const { outcome, project } = update(w, tree);
    const done = kept(outcome);
    expect(readEntry(w.catalog, project, w.rootId).tree).toEqual(viaCreate(w, tree));
    expect(done.updated.find((u) => u.markingId === button.ref)?.changed).toContain(
      'parent',
    );
  });
});
