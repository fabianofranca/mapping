import { describe, expect, it } from 'vitest';
import {
  BatchRuleError,
  approximateMeasurer,
  componentTypes,
  createBatchMarking,
  createMarking,
  projectIndex,
  setBatchValues,
  addBatchTypedAnnotation,
  type AnnotationResolver,
  type ComponentCatalog,
  type CreateMarkingArgs,
  type Project,
} from '../../src/model';
import { resolveType } from '../../src/model/batchRefs';
import {
  checkBatchTree,
  createBatchTree,
  createBatchTreeSteps,
  type CreateTreeArgs,
  type TreeContext,
  type TreeOutcome,
} from '../../src/model/batchTree';
import type { IntentNode } from '../../src/model/intentTree';
import { loadScreenLibrary, SCREEN_LIBRARIES } from '../support/screenLibraries';
import { libraryWith } from '../support/materializedSizeLibrary';
import { treeSamples } from '../support/treeSamples';
import { slotsLibrary, slotsProject, SCREEN as SLOTS_SCREEN } from '../mcp/slotsProject';
import { componentProject, testCatalog } from './componentFixtures';

// The creation rule of an intent tree (`docs/TREE-FORMAT.md`): the first pass that lists every problem by node
// and the creation through `createBatchMarking`, so the project is the one a list of `create_marking`
// operations leaves (decision 9). Run on both shared libraries (`describe.each`) and, for the edge cases, on the
// `slots` and `materialized-size` fixtures and on the small `test` library written in the fixtures.

type Alias = { readonly kind: 'marking' | 'annotation'; readonly id: string };

interface Harness {
  readonly ctx: TreeContext;
  readonly base: Project;
  readonly aliases: Map<string, Alias>;
}

/** The hooks a caller gives the rules: references, aliases (the tree's own go through `aliases`) and values. */
function harness(catalog: ComponentCatalog, base: Project): Harness {
  const aliases = new Map<string, Alias>();
  const named = (ref: string, kind: Alias['kind']): string => {
    if (!ref.startsWith('$')) return ref;
    const found = aliases.get(ref);
    if (found === undefined) {
      throw new BatchRuleError('unknown-alias', `unknown alias: ${ref}`, { alias: ref });
    }
    if (found.kind !== kind) {
      throw new BatchRuleError('wrong-kind', `the alias ${ref} is not a ${kind}`);
    }
    return found.id;
  };
  const res: AnnotationResolver = {
    marking: (ref) => named(ref, 'marking'),
    annotation: (ref) => named(ref, 'annotation'),
    layer: (ref, p) => {
      const layer = projectIndex(p).layers.get(ref);
      if (layer === undefined) throw new BatchRuleError('not-found', `no layer ${ref}`);
      return layer;
    },
    type: (ref, p) => resolveType(p, ref),
    rowAlias: (name) => {
      throw new BatchRuleError('unknown-alias', `unknown alias: ${name}`);
    },
    aliasTaken: (name) => aliases.has(name),
    markingLabel: (_p, id) => id,
  };
  const ctx: TreeContext = {
    catalog,
    measurer: approximateMeasurer,
    refs: {
      marking: (ref) => named(ref, 'marking'),
      container: (ref) => named(ref, 'marking'),
      layer: (ref) => res.layer(ref, base),
      type: (ref) => resolveType(base, ref),
      nearTarget: (ref) => ({
        kind: projectIndex(base).containers.has(ref) ? 'container' : 'marking',
        id: ref,
      }),
      pageFor: () => undefined,
      componentType: (p, type) =>
        componentTypes(p, catalog).find(
          (t) => t.specId === type.specId && t.typeId === type.typeId,
        ) ?? null,
      markingLabel: (_p, id) => id,
      containerLabel: (_p, id) => id,
      guardMinSize: (_minSize, _what, run) => run(),
    },
    annotate: {
      typed: (p, id, markingId, args) =>
        addBatchTypedAnnotation(res, p, id, markingId, { ...args, ownerId: null }, []),
      setValues: (p, annotationId, values) =>
        setBatchValues(res, p, annotationId, values, []),
    },
    aliases: {
      taken: (alias) => aliases.has(alias),
      define: (alias, kind, id) => void aliases.set(alias, { kind, id }),
      forget: (alias) => void aliases.delete(alias),
    },
  };
  return { ctx, base, aliases };
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** The project with its generated ids replaced by the order they first appear in (creation order). */
function normalized(p: Project): string {
  const seen = new Map<string, string>();
  return JSON.stringify(p).replace(UUID, (id) => {
    if (!seen.has(id)) seen.set(id, `#${seen.size + 1}`);
    return seen.get(id)!;
  });
}

function created(outcome: TreeOutcome) {
  if (!outcome.ok) {
    throw new Error(`the tree was refused: ${JSON.stringify(outcome.problems, null, 1)}`);
  }
  return outcome;
}

function refused(outcome: TreeOutcome) {
  if (outcome.ok) throw new Error('the tree was created');
  return outcome;
}

/** The list of `create_marking` calls of decision 9: pre-order, the root by its position, the rest inside the parent. */
function createList(
  h: Harness,
  tree: IntentNode,
  where: { container?: string; inside?: string; at?: { x: number; y: number } },
): Project {
  let p = h.base;
  const walk = (node: IntentNode, parentId: string | null): void => {
    const args: CreateMarkingArgs = {
      ...(parentId === null
        ? {
            ...(where.container === undefined ? {} : { container: where.container }),
            ...(where.inside === undefined ? {} : { inside: where.inside }),
            // The list's root asks for a position through a `rect`; its width and height are ignored.
            ...(where.container === undefined && where.inside === undefined
              ? {}
              : where.at === undefined
                ? where.container === undefined
                  ? {}
                  : { rect: { x: 0, y: 0, width: 10, height: 10 } }
                : { rect: { ...where.at, width: 10, height: 10 } }),
          }
        : { inside: parentId }),
      ...(node.slot === undefined ? {} : { slot: node.slot }),
      ...(node.name === undefined ? {} : { name: node.name }),
      annotation: {
        type: node.type,
        ...(node.values === undefined ? {} : { values: node.values }),
      },
    };
    const made = createBatchMarking(h.ctx, p, args);
    p = made.project;
    for (const child of node.children ?? []) walk(child, made.markingId);
  };
  walk(tree, null);
  return p;
}

const BY_LIBRARY = {
  ui: {
    leaf: 'ui/button',
    text: 'label',
    option: 'variant',
    holder: 'ui/column',
    holderSlot: 'items',
  },
  blocks: {
    leaf: 'blocks/action',
    text: 'caption',
    option: 'tone',
    holder: 'blocks/stack',
    holderSlot: 'parts',
  },
} as const;

describe.each(SCREEN_LIBRARIES)('createBatchTree on the shared library $id', (lib) => {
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

  it.each(trees)(
    'the %s sample gives the project of its list of create_marking calls',
    (_n, tree) => {
      const h = harness(catalog, base);
      const outcome = created(createBatchTree(h.ctx, base, { container: 'I1', tree }));
      const list = createList(harness(catalog, base), tree, { container: 'I1' });
      expect(normalized(outcome.project)).toBe(normalized(list));
      expect(outcome.project).not.toBe(base);
    },
  );

  it("starts the root at `at` (the default is the container's corner)", () => {
    const h = harness(catalog, base);
    const placed = created(
      createBatchTree(h.ctx, base, {
        container: 'I1',
        at: { x: 40, y: 30 },
        tree: { type: kinds.leaf },
      }),
    );
    const list = createList(
      harness(catalog, base),
      { type: kinds.leaf },
      {
        container: 'I1',
        at: { x: 40, y: 30 },
      },
    );
    expect(normalized(placed.project)).toBe(normalized(list));
    expect(placed.created[0]!.marking.rect).toMatchObject({ x: 40, y: 30 });
    const corner = created(
      createBatchTree(harness(catalog, base).ctx, base, {
        container: 'I1',
        tree: { type: kinds.leaf },
      }),
    );
    expect(corner.created[0]!.marking.rect).toMatchObject({ x: 0, y: 0 });
  });

  it('asks for no size: a root with `at` gets no note about an ignored one', () => {
    const outcome = created(
      createBatchTree(harness(catalog, base).ctx, base, {
        container: 'I1',
        at: { x: 10, y: 10 },
        tree: samples.team,
      }),
    );
    expect(outcome.created.flatMap((c) => c.notes)).toEqual([]);
  });

  it('creates a root inside a component with a slot, accepting the name of its only slot', () => {
    const h = harness(catalog, base);
    const holder = createBatchMarking(h.ctx, base, {
      container: 'I1',
      annotation: { type: kinds.holder },
    });
    const tree: IntentNode = {
      type: kinds.holder,
      children: [{ type: kinds.leaf }],
      slot: kinds.holderSlot,
    };
    h.aliases.set('$holder', { kind: 'marking', id: holder.markingId });
    const outcome = created(
      createBatchTree(h.ctx, holder.project, { inside: '$holder', tree }),
    );
    const list = createList(
      (() => {
        const l = harness(catalog, base);
        l.aliases.set('$holder', { kind: 'marking', id: holder.markingId });
        return { ...l, base: holder.project };
      })(),
      tree,
      { inside: '$holder' },
    );
    expect(normalized(outcome.project)).toBe(normalized(list));
    const root = outcome.created[0]!.marking;
    expect(root.parentId).toBe(holder.markingId);
    // The holder has one slot, so none is stored; the `slots` fixture below stores the one the root names.
    expect(root.slot).toBeUndefined();
  });

  it('ignores `at` inside a component with a slot', () => {
    const h = harness(catalog, base);
    const holder = createBatchMarking(h.ctx, base, {
      container: 'I1',
      annotation: { type: kinds.holder },
    });
    h.aliases.set('$holder', { kind: 'marking', id: holder.markingId });
    const outcome = created(
      createBatchTree(h.ctx, holder.project, {
        inside: '$holder',
        at: { x: 500, y: 500 },
        tree: { type: kinds.leaf },
      }),
    );
    expect(outcome.created[0]!.notes).toEqual([]);
    expect(outcome.created[0]!.marking.rect.x).not.toBe(500);
  });

  it('creates a root inside an observation marking, centered without `at`', () => {
    const h = harness(catalog, base);
    const rect = { x: 100, y: 100, width: 400, height: 300 };
    const plain = createMarking(base, {
      id: 'observed',
      containerId: 'I1',
      rect,
      name: 'Region',
      decorative: false,
    });
    h.aliases.set('$region', { kind: 'marking', id: 'observed' });
    const tree: IntentNode = { type: kinds.leaf };
    const outcome = created(createBatchTree(h.ctx, plain, { inside: '$region', tree }));
    const list = createBatchMarking(harness(catalog, base).ctx, plain, {
      inside: 'observed',
      annotation: { type: kinds.leaf },
    });
    expect(normalized(outcome.project)).toBe(normalized(list.project));
    expect(outcome.created[0]!.marking.parentId).toBe('observed');
  });

  it('names the node, the marking and the annotation of every instance', () => {
    const outcome = created(
      createBatchTree(harness(catalog, base).ctx, base, {
        container: 'I1',
        tree: samples.team,
      }),
    );
    const total = (function count(node: IntentNode): number {
      return 1 + (node.children ?? []).reduce((sum, c) => sum + count(c), 0);
    })(samples.team);
    expect(outcome.created).toHaveLength(total);
    expect(outcome.created[0]!.node).toBe('tree');
    expect(outcome.created[1]!.node).toBe('tree.children[0]');
    const index = projectIndex(outcome.project);
    for (const made of outcome.created) {
      expect(index.markings.get(made.markingId)).toBe(made.marking);
      expect(made.annotationId).not.toBeNull();
      expect(made.typeRef).not.toBeNull();
      expect(made.componentName).not.toBeNull();
    }
  });

  describe('the first pass', () => {
    const run = (tree: unknown, args: Partial<CreateTreeArgs> = {}) => {
      const h = harness(catalog, base);
      return checkBatchTree(h.ctx, base, { container: 'I1', tree, ...args });
    };

    it('lists every problem at once, each with its node and the code of its table', () => {
      const found = run({
        type: kinds.holder,
        children: [
          { type: 'nothing/here' },
          { type: kinds.leaf, values: { nope: 'x' } },
          { type: kinds.leaf, values: { [kinds.text]: 5 } },
          { type: kinds.leaf, values: { [kinds.option]: 'huge' } },
          { type: kinds.leaf, rect: { x: 0, y: 0, width: 1, height: 1 } },
          { type: kinds.leaf, slot: 'nowhere' },
          { type: kinds.leaf, as: 'bad' },
        ],
      });
      expect(found.problems.map((p) => [p.node, p.code])).toEqual([
        ['tree.children[0]', 'unknown-type'],
        ['tree.children[1]', 'unknown-field'],
        ['tree.children[2]', 'invalid-value'],
        ['tree.children[3]', 'unknown-option'],
        ['tree.children[4]', 'invalid-arguments'],
        ['tree.children[5]', 'invalid-arguments'],
        ['tree.children[6]', 'invalid-alias'],
      ]);
      expect(found.problems[1]!.details).toMatchObject({ key: 'nope' });
      expect(found.problems[2]!.details).toMatchObject({ key: kinds.text });
      expect(found.problems[3]!.details).toMatchObject({ key: kinds.option });
      expect(found.problems[5]!.details).toMatchObject({
        detail: { slots: [expect.objectContaining({ id: kinds.holderSlot })] },
      });
    });

    it('returns the project untouched when a tree has a problem', () => {
      const h = harness(catalog, base);
      const outcome = refused(
        createBatchTree(h.ctx, base, {
          container: 'I1',
          tree: {
            type: kinds.holder,
            children: [{ type: kinds.leaf }, { type: 'nothing/here' }],
          },
        }),
      );
      expect(outcome.project).toBe(base);
      expect(outcome.problems.map((p) => p.node)).toEqual(['tree.children[1]']);
      expect(h.aliases.size).toBe(0);
    });

    it('a shape problem and a type problem come in one list', () => {
      const found = run({
        type: kinds.holder,
        children: [{ type: kinds.leaf, rect: {} }, 5, { type: 'nothing/here' }],
      });
      expect(found.problems.map((p) => [p.node, p.code])).toEqual([
        ['tree.children[0]', 'invalid-arguments'],
        ['tree.children[1]', 'invalid-arguments'],
        ['tree.children[2]', 'unknown-type'],
      ]);
    });

    it('refuses `slot` on a root without `inside`', () => {
      const found = run({ type: kinds.leaf, slot: kinds.holderSlot });
      expect(found.problems.map((p) => [p.node, p.code])).toEqual([
        ['tree', 'invalid-arguments'],
      ]);
      expect(found.problems[0]!.message).toContain('`inside`');
    });

    it('refuses children under a type without a slot, once, at the parent', () => {
      const found = run({
        type: kinds.leaf,
        children: [{ type: kinds.leaf, slot: 'x' }, { type: kinds.leaf }],
      });
      expect(found.problems.map((p) => [p.node, p.code])).toEqual([
        ['tree', 'invalid-parent'],
      ]);
      expect(found.problems[0]!.details).toMatchObject({ children: 2 });
    });

    it("refuses what the operation's own arguments get wrong, with no node", () => {
      const none = run({ type: kinds.leaf }, { container: undefined });
      expect(none.problems).toEqual([
        expect.objectContaining({ code: 'invalid-arguments' }),
      ]);
      expect(none.problems[0]!.node).toBeUndefined();
      const both = run({ type: kinds.leaf }, { inside: 'x' });
      expect(both.problems[0]!.node).toBeUndefined();
      expect(both.problems[0]!.message).toContain('`container`');
      const badAt = run({ type: kinds.leaf }, { at: { x: 'a', y: 1 } as never });
      expect(badAt.problems[0]!.node).toBeUndefined();
      expect(badAt.problems[0]!.message).toContain('`at`');
    });

    it('caps the problems at 100 and ends with the count of the rest', () => {
      const found = run({
        type: kinds.holder,
        children: Array.from({ length: 130 }, () => ({ type: 'nothing/here' })),
      });
      expect(found.problems).toHaveLength(101);
      expect(found.problems[99]!.node).toBe('tree.children[99]');
      const last = found.problems[100]!;
      expect(last).toMatchObject({ code: 'invalid-arguments', details: { omitted: 30 } });
      expect(last.node).toBeUndefined();
      expect(found.omitted).toBe(30);
    });

    it('is the same for the parsed content of a file', () => {
      const tree = {
        type: kinds.holder,
        children: [{ type: 'nothing/here' }, { type: kinds.leaf, values: { nope: 1 } }],
      };
      expect(run(JSON.parse(JSON.stringify(tree)))).toEqual(run(tree));
    });
  });

  describe('one-node trees: the first pass refuses exactly when create_marking refuses', () => {
    const cases: [string, Record<string, unknown>, boolean][] = [
      ['a valid leaf', { type: kinds.leaf, values: { [kinds.text]: 'Hi' } }, true],
      ['a valid leaf with a name', { type: kinds.leaf, name: 'Go' }, true],
      ['the type by its id alone', { type: kinds.leaf.split('/')[1] }, true],
      ['an unknown type', { type: 'nothing/here' }, false],
      ['an unknown field', { type: kinds.leaf, values: { nope: 'x' } }, false],
      [
        'a value of the wrong kind',
        { type: kinds.leaf, values: { [kinds.text]: 7 } },
        false,
      ],
      [
        'an option the field lacks',
        { type: kinds.leaf, values: { [kinds.option]: 'huge' } },
        false,
      ],
      ['an empty value', { type: kinds.leaf, values: { [kinds.text]: '' } }, true],
      ['a null value', { type: kinds.leaf, values: { [kinds.text]: null } }, true],
      ['a slot without `inside`', { type: kinds.leaf, slot: kinds.holderSlot }, false],
    ];

    it.each(cases)('%s', (_label, node, accepted) => {
      const h = harness(catalog, base);
      const first = checkBatchTree(h.ctx, base, { container: 'I1', tree: node });
      let thrown: unknown = null;
      try {
        createBatchMarking(harness(catalog, base).ctx, base, {
          container: 'I1',
          ...(node.slot === undefined ? {} : { slot: node.slot as string }),
          ...(node.name === undefined ? {} : { name: node.name as string }),
          annotation: {
            type: node.type as string,
            ...(node.values === undefined
              ? {}
              : { values: node.values as Record<string, never> }),
          },
        });
      } catch (error) {
        thrown = error;
      }
      expect(thrown === null).toBe(accepted);
      expect(first.problems.length === 0).toBe(accepted);
      if (thrown !== null) {
        const code = (thrown as { code?: string }).code;
        expect(first.problems.map((p) => p.code)).toContain(code);
      }
    });
  });

  describe('the creation', () => {
    it('yields once per node and createBatchTree gives the same result', () => {
      const tree = samples.team;
      const total = (function count(node: IntentNode): number {
        return 1 + (node.children ?? []).reduce((sum, c) => sum + count(c), 0);
      })(tree);
      const steps = createBatchTreeSteps(harness(catalog, base).ctx, base, {
        container: 'I1',
        tree,
      });
      const seen: string[] = [];
      let next = steps.next();
      while (next.done !== true) {
        seen.push(next.value.node);
        expect(next.value).toMatchObject({ total });
        next = steps.next();
      }
      expect(seen).toHaveLength(total);
      expect(seen[0]).toBe('tree');
      const drained = created(
        createBatchTree(harness(catalog, base).ctx, base, { container: 'I1', tree }),
      );
      expect(normalized(next.value.project)).toBe(normalized(drained.project));
    });

    it('yields nothing for a tree that the first pass refuses', () => {
      const steps = createBatchTreeSteps(harness(catalog, base).ctx, base, {
        container: 'I1',
        tree: { type: 'nothing/here' },
      });
      const first = steps.next();
      expect(first.done).toBe(true);
    });

    it('stops where the caller stops: nothing is returned for a tree not drained', () => {
      const h = harness(catalog, base);
      const steps = createBatchTreeSteps(h.ctx, base, {
        container: 'I1',
        tree: samples.team,
      });
      steps.next();
      steps.return(undefined as never);
      expect(base.markings).toHaveLength(0);
    });
  });

  describe('the aliases', () => {
    const tree: IntentNode = {
      type: kinds.holder,
      as: '$box',
      annotationAs: '$boxData',
      children: [
        { type: kinds.leaf, as: '$first' },
        { type: kinds.leaf, as: '$second' },
      ],
    };

    it('define the marking and annotation aliases of the nodes, in creation order', () => {
      const h = harness(catalog, base);
      const outcome = created(createBatchTree(h.ctx, base, { container: 'I1', tree }));
      expect([...h.aliases.keys()]).toEqual(['$box', '$boxData', '$first', '$second']);
      expect(h.aliases.get('$box')).toEqual({
        kind: 'marking',
        id: outcome.created[0]!.markingId,
      });
      expect(h.aliases.get('$boxData')).toEqual({
        kind: 'annotation',
        id: outcome.created[0]!.annotationId,
      });
      expect(outcome.created[1]).toMatchObject({ alias: '$first' });
      expect(outcome.created[0]).toMatchObject({
        alias: '$box',
        annotationAlias: '$boxData',
      });
    });

    it('a repeated alias in the tree is `duplicate-alias`, at the later node', () => {
      const found = checkBatchTree(harness(catalog, base).ctx, base, {
        container: 'I1',
        tree: {
          type: kinds.holder,
          as: '$a',
          children: [
            { type: kinds.leaf, as: '$b' },
            { type: kinds.leaf, annotationAs: '$a' },
          ],
        },
      });
      expect(found.problems.map((p) => [p.node, p.code])).toEqual([
        ['tree.children[1]', 'duplicate-alias'],
      ]);
    });

    it('an alias the batch already has is `duplicate-alias`', () => {
      const h = harness(catalog, base);
      h.aliases.set('$taken', { kind: 'marking', id: 'x' });
      const found = checkBatchTree(h.ctx, base, {
        container: 'I1',
        tree: { type: kinds.leaf, as: '$taken' },
      });
      expect(found.problems.map((p) => [p.node, p.code])).toEqual([
        ['tree', 'duplicate-alias'],
      ]);
    });

    it('a malformed alias is `invalid-alias`', () => {
      const found = checkBatchTree(harness(catalog, base).ctx, base, {
        container: 'I1',
        tree: { type: kinds.leaf, as: 'no-dollar', annotationAs: '$has space' },
      });
      expect(found.problems.map((p) => [p.node, p.code])).toEqual([
        ['tree', 'invalid-alias'],
        ['tree', 'invalid-alias'],
      ]);
    });
  });
});

describe('createBatchTree with references and refusals the model raises (the `test` library)', () => {
  const catalog = testCatalog();
  const base = componentProject();

  it('a later node cites an earlier one by alias, and a forward citation is `unknown-alias`', () => {
    const h = harness(catalog, base);
    const outcome = created(
      createBatchTree(h.ctx, base, {
        container: 'I1',
        tree: {
          type: 'test/column',
          children: [
            { type: 'test/text', annotationAs: '$first', values: { label: 'One' } },
            {
              type: 'test/text',
              values: { label: 'Two', target: { annotation: '$first', key: 'label' } },
            },
          ],
        },
      }),
    );
    const annotations = projectIndex(outcome.project).annotations;
    const [, first, second] = outcome.created;
    const cited = annotations.get(second!.annotationId!)!.values!.target as {
      annotationId: string;
    };
    expect(cited.annotationId).toBe(first!.annotationId);

    const forward = refused(
      createBatchTree(harness(catalog, base).ctx, base, {
        container: 'I1',
        tree: {
          type: 'test/column',
          children: [
            {
              type: 'test/text',
              values: { target: { annotation: '$later', key: 'label' } },
            },
            { type: 'test/text', annotationAs: '$later' },
          ],
        },
      }),
    );
    expect(forward.problems.map((p) => [p.node, p.code])).toEqual([
      ['tree.children[0]', 'unknown-alias'],
    ]);
    expect(forward.project).toBe(base);
  });

  it('goes on past a node the context refuses: its subtree is skipped, its siblings are checked', () => {
    const h = harness(catalog, base);
    // The caller's hooks may refuse what the first pass cannot see: this one refuses a value of the column.
    const ctx: TreeContext = {
      ...h.ctx,
      annotate: {
        ...h.ctx.annotate,
        setValues: (p, annotationId, values) => {
          if (values.spacing === 99) {
            throw new BatchRuleError('invalid-ref-value', 'refused by the caller');
          }
          return h.ctx.annotate.setValues(p, annotationId, values);
        },
      },
    };
    const outcome = refused(
      createBatchTree(ctx, base, {
        container: 'I1',
        tree: {
          type: 'test/column',
          children: [
            {
              type: 'test/column',
              values: { spacing: 99 },
              children: [{ type: 'test/text', values: { label: 'skipped' } }],
            },
            {
              type: 'test/text',
              values: { target: { annotation: '$missing', key: 'label' } },
            },
            { type: 'test/text', values: { label: 'fine' } },
          ],
        },
      }),
    );
    expect(outcome.project).toBe(base);
    // The grandchild is skipped: no entry for it. The second child is refused for its own reference.
    expect(outcome.problems.map((p) => [p.node, p.code])).toEqual([
      ['tree.children[0]', 'invalid-ref-value'],
      ['tree.children[1]', 'unknown-alias'],
    ]);
    expect(outcome.problems[0]!.cause).toBeInstanceOf(Error);
  });

  it('a tree that fails in the creation pass leaves no alias in the caller table', () => {
    const h = harness(catalog, base);
    const ctx: TreeContext = {
      ...h.ctx,
      annotate: {
        ...h.ctx.annotate,
        setValues: (p, annotationId, values) => {
          if (values.label === 'refused') {
            throw new BatchRuleError('invalid-ref-value', 'refused by the caller');
          }
          return h.ctx.annotate.setValues(p, annotationId, values);
        },
      },
    };
    const tree = {
      type: 'test/column',
      as: '$a',
      annotationAs: '$aData',
      children: [
        { type: 'test/text', as: '$b', values: { label: 'fine' } },
        { type: 'test/text', values: { label: 'refused' } },
      ],
    };
    const outcome = refused(createBatchTree(ctx, base, { container: 'I1', tree }));
    expect(outcome.project).toBe(base);
    expect(h.aliases.size).toBe(0);
    // The corrected tree can use the same aliases.
    const again = created(
      createBatchTree(ctx, base, {
        container: 'I1',
        tree: { ...tree, children: [tree.children[0]!] },
      }),
    );
    expect([...h.aliases.keys()]).toEqual(['$a', '$aData', '$b']);
    expect(again.created).toHaveLength(2);
  });

  it('refuses an `at` that is not a position without throwing', () => {
    const h = harness(catalog, base);
    const found = checkBatchTree(h.ctx, base, {
      container: 'I1',
      at: null as unknown as { x: number; y: number },
      tree: { type: 'test/column' },
    });
    expect(found.problems.map((p) => [p.node, p.code])).toEqual([
      [undefined, 'invalid-arguments'],
    ]);
  });

  it('a type without a component stays with create_marking and a `rect`', () => {
    const found = checkBatchTree(harness(catalog, base).ctx, base, {
      container: 'I1',
      tree: { type: 'test/plain' },
    });
    expect(found.problems.map((p) => [p.node, p.code])).toEqual([
      ['tree', 'invalid-arguments'],
    ]);
    expect(found.problems[0]!.message).toContain('create_marking');
    expect(found.problems[0]!.message).toContain('`rect`');
    let code: string | null = null;
    try {
      createBatchMarking(harness(catalog, base).ctx, base, {
        container: 'I1',
        annotation: { type: 'test/plain' },
      });
    } catch (error) {
      code = (error as { code: string }).code;
    }
    expect(code).toBe('invalid-arguments');
  });

  it('a type whose component the catalog lacks is refused like one without a component', () => {
    const found = checkBatchTree(harness(new Map(), base).ctx, base, {
      container: 'I1',
      tree: { type: 'test/text' },
    });
    expect(found.problems.map((p) => [p.node, p.code])).toEqual([
      ['tree', 'invalid-arguments'],
    ]);
  });

  it('a table value that is not a list is `invalid-value`, as in create_marking', () => {
    const found = checkBatchTree(harness(catalog, base).ctx, base, {
      container: 'I1',
      tree: { type: 'test/text', values: { items: 'rows' } },
    });
    expect(found.problems.map((p) => [p.node, p.code])).toEqual([
      ['tree', 'invalid-value'],
    ]);
  });

  it('the tree of a project with two libraries mixes their types', () => {
    const h = harness(catalog, base);
    const outcome = created(
      createBatchTree(h.ctx, base, {
        container: 'I1',
        tree: {
          type: 'test/column',
          children: [{ type: 'test/text' }, { type: 'test/wide' }],
        },
      }),
    );
    expect(outcome.created).toHaveLength(3);
  });
});

describe('createBatchTree on the `slots` fixture (two slots that take the same type)', () => {
  const { catalog } = slotsLibrary();
  const base = slotsProject(() => undefined);

  it('puts a child in each of the two slots that take the same type, in the slots named', () => {
    const tree: IntentNode = {
      type: 'slots/bar',
      children: [
        { type: 'slots/pin', slot: 'navigationIcon' },
        { type: 'slots/pin', slot: 'actions' },
        { type: 'slots/pin', slot: 'actions' },
      ],
    };
    const h = harness(catalog, base);
    const outcome = created(
      createBatchTree(h.ctx, base, { container: SLOTS_SCREEN, tree }),
    );
    expect(outcome.created.map((c) => c.marking.slot)).toEqual([
      undefined,
      'navigationIcon',
      'actions',
      'actions',
    ]);
    const list = createList(harness(catalog, base), tree, { container: SLOTS_SCREEN });
    expect(normalized(outcome.project)).toBe(normalized(list));
  });

  it('without `slot` a child goes to the first slot that takes its type and is not full', () => {
    const tree: IntentNode = {
      type: 'slots/bar',
      children: [{ type: 'slots/pin' }, { type: 'slots/pin' }],
    };
    const outcome = created(
      createBatchTree(harness(catalog, base).ctx, base, {
        container: SLOTS_SCREEN,
        tree,
      }),
    );
    expect(outcome.created.map((c) => c.marking.slot)).toEqual([
      undefined,
      'navigationIcon',
      'actions',
    ]);
  });

  it("a `slot` the parent lacks lists the parent's slots in `detail.slots`", () => {
    const found = checkBatchTree(harness(catalog, base).ctx, base, {
      container: SLOTS_SCREEN,
      tree: { type: 'slots/bar', children: [{ type: 'slots/pin', slot: 'middle' }] },
    });
    expect(found.problems).toEqual([
      expect.objectContaining({
        node: 'tree.children[0]',
        code: 'invalid-arguments',
        details: expect.objectContaining({
          detail: {
            slots: [
              expect.objectContaining({ id: 'navigationIcon' }),
              expect.objectContaining({ id: 'actions' }),
            ],
          },
        }),
      }),
    ]);
  });

  it('a slot that is full is no refusal: the child is created as create_marking creates it', () => {
    const tree: IntentNode = {
      type: 'slots/bar',
      children: [
        { type: 'slots/pin', slot: 'navigationIcon' },
        { type: 'slots/pin', slot: 'navigationIcon' },
      ],
    };
    const outcome = created(
      createBatchTree(harness(catalog, base).ctx, base, {
        container: SLOTS_SCREEN,
        tree,
      }),
    );
    expect(outcome.created.map((c) => c.marking.slot)).toEqual([
      undefined,
      'navigationIcon',
      'navigationIcon',
    ]);
    const list = createList(harness(catalog, base), tree, { container: SLOTS_SCREEN });
    expect(normalized(outcome.project)).toBe(normalized(list));
  });
});

describe('createBatchTree on the `materialized-size` fixture', () => {
  const { catalog, base } = libraryWith();

  it("a root at the default `at` takes the room to the container's far edge, three levels deep", () => {
    const tree: IntentNode = {
      type: 'materialized-size/box',
      children: [
        {
          type: 'materialized-size/box',
          children: [
            { type: 'materialized-size/label', values: { text: 'One' } },
            { type: 'materialized-size/label', values: { text: 'Two' } },
          ],
        },
        { type: 'materialized-size/label', values: { text: 'Three' } },
      ],
    };
    const outcome = created(
      createBatchTree(harness(catalog, base).ctx, base, { container: 'I1', tree }),
    );
    const list = createList(harness(catalog, base), tree, { container: 'I1' });
    expect(normalized(outcome.project)).toBe(normalized(list));
    expect(outcome.created[0]!.marking.rect).toMatchObject({ x: 0, y: 0 });
  });
});
