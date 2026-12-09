// CC1: walking the `component` nodes of a template and finding the cycles between types.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  ComponentNodeTemplate,
  ResolvedComponentField,
  TemplateNode,
} from '../../../src/model/components/componentFormat';
import {
  attachResolvedComponents,
  componentNodeIds,
  componentNodes,
  findComponentCycles,
  resolvedFields,
} from '../../../src/model/components/nesting';

const comp = (id: string): TemplateNode => ({ type: 'component', id });
const frame = (...children: TemplateNode[]): TemplateNode => ({
  type: 'frame',
  children,
});

describe('componentNodes', () => {
  it('finds nodes through frame children, with their paths', () => {
    const template = frame(comp('a'), frame(comp('b')), { type: 'rect' });
    expect(componentNodes(template).map((n) => [n.path, n.node.id])).toEqual([
      ['template.children[0]', 'a'],
      ['template.children[1].children[0]', 'b'],
    ]);
  });

  it('descends into a repeat template and a slot fallback', () => {
    const template = frame(
      {
        type: 'repeat',
        field: 'rows',
        template: frame(comp('row')) as never,
      },
      {
        type: 'slot',
        fallback: frame(comp('fb')) as never,
      },
    );
    expect(componentNodes(template).map((n) => [n.path, n.node.id])).toEqual([
      ['template.children[0].template.children[0]', 'row'],
      ['template.children[1].fallback.children[0]', 'fb'],
    ]);
  });

  it('accepts a root that is itself a component node and a custom base path', () => {
    expect(componentNodes(comp('x'), 'root').map((n) => n.path)).toEqual(['root']);
    expect(componentNodes(frame(), 'template')).toEqual([]);
  });
});

describe('findComponentCycles', () => {
  const graph = (edges: Record<string, string[]>) => new Map(Object.entries(edges));

  it('is empty for an acyclic graph (and for ids with no entry)', () => {
    expect(findComponentCycles(graph({ a: ['b', 'c'], b: ['c'], c: [] }))).toEqual([]);
    expect(findComponentCycles(graph({ a: ['missing'] }))).toEqual([]);
  });

  it('finds a self-loop, a two-step and a three-step cycle, closing on the first id', () => {
    expect(findComponentCycles(graph({ a: ['a'] }))).toEqual([['a', 'a']]);
    expect(findComponentCycles(graph({ a: ['b'], b: ['a'] }))).toEqual([['a', 'b', 'a']]);
    expect(findComponentCycles(graph({ a: ['b'], b: ['c'], c: ['a'] }))).toEqual([
      ['a', 'b', 'c', 'a'],
    ]);
  });

  it('reports each cycle once, starting at its smallest id, in a deterministic order', () => {
    const cycles = findComponentCycles(graph({ c: ['b'], b: ['c', 'a'], a: ['b'] }));
    expect(cycles).toEqual([
      ['a', 'b', 'a'],
      ['b', 'c', 'b'],
    ]);
  });

  it('handles shared sub-cycles and repeated edges without looping', () => {
    const cycles = findComponentCycles(
      graph({ a: ['b', 'b', 'c'], b: ['a', 'c'], c: ['a'] }),
    );
    expect(cycles).toEqual([
      ['a', 'b', 'a'],
      ['a', 'b', 'c', 'a'],
      ['a', 'c', 'a'],
    ]);
  });
});

describe('findComponentCycles: bounds', () => {
  const nodes = (n: number) =>
    Array.from({ length: n }, (_, i) => `t${String(i).padStart(2, '0')}`);

  it('a dense acyclic graph returns no cycle, fast', () => {
    const ids = nodes(30);
    const graph = new Map(ids.map((id, i) => [id, ids.slice(i + 1)]));
    const started = Date.now();
    expect(findComponentCycles(graph)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('a dense strongly connected graph still covers every node when the budget runs out', () => {
    const ids = nodes(8);
    const graph = new Map(ids.map((id) => [id, ids.filter((o) => o !== id)]));
    const cycles = findComponentCycles(graph, 5);
    const covered = new Set(cycles.flatMap((c) => c));
    for (const id of ids) expect(covered.has(id), id).toBe(true);
    for (const c of cycles) expect(c[0]).toBe(c[c.length - 1]);
    // Each cycle is canonical (starts at its smallest id) and appears once.
    expect(new Set(cycles.map((c) => c.join('>'))).size).toBe(cycles.length);
    for (const c of cycles)
      expect(c.slice(0, -1).every((x) => x >= (c[0] as string))).toBe(true);
  });

  it('a self-loop in a bigger graph is found', () => {
    expect(
      findComponentCycles(
        new Map([
          ['a', ['b']],
          ['b', ['b']],
        ]),
      ),
    ).toEqual([['b', 'b']]);
  });
});

// Instance swap (stage #3132, IS1): the candidates of a node and the nesting graph.
describe('componentNodeIds', () => {
  const field = (
    key: string,
    extra: Partial<ResolvedComponentField> = {},
  ): ResolvedComponentField => ({ key, type: 'string', required: false, ...extra });
  const kind = field('kind', { type: 'enum', options: ['a', 'b', 'c'] });
  const node = (id: unknown): ComponentNodeTemplate =>
    ({ type: 'component', id }) as ComponentNodeTemplate;

  it('a literal id is the only candidate', () => {
    expect(componentNodeIds(node('chip'))).toEqual({ ids: ['chip'], open: false });
  });

  it('a $field of an enum field gives its options, then the default, with no repeats', () => {
    expect(componentNodeIds(node({ $field: 'kind', default: 'z' }), [kind]).ids).toEqual([
      'a',
      'b',
      'c',
      'z',
    ]);
    expect(componentNodeIds(node({ $field: 'kind', default: 'b' }), [kind]).ids).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('a dotted $field walks the object: an enum inside gives its options (OB5)', () => {
    const variant = field('variant', {
      type: 'object',
      fields: [
        field('kind', { type: 'enum', options: ['a', 'b'] }),
        field('deep', {
          type: 'object',
          fields: [field('x', { type: 'enum', options: ['d'] })],
        }),
        field('label'),
      ],
    });
    expect(componentNodeIds(node({ $field: 'variant.kind' }), [variant])).toEqual({
      ids: ['a', 'b'],
      open: false,
    });
    expect(componentNodeIds(node({ $field: 'variant.deep.x' }), [variant]).ids).toEqual([
      'd',
    ]);
    expect(componentNodeIds(node({ $field: 'variant.label' }), [variant]).open).toBe(
      true,
    );
    expect(componentNodeIds(node({ $field: 'variant.nope' }), [variant]).open).toBe(true);
  });

  it('inside a repeat the row column shadows first, and a column that is an object is walked (OB5)', () => {
    const items = field('items', {
      type: 'table',
      columns: [
        {
          key: 'price',
          fields: [field('tone', { type: 'enum', options: ['row1', 'row2'] })],
        },
      ],
    });
    const price = field('price', {
      type: 'object',
      fields: [field('tone', { type: 'enum', options: ['top'] })],
    });
    expect(
      componentNodeIds(node({ $field: 'price.tone' }), [items, price], ['items']).ids,
    ).toEqual(['row1', 'row2']);
    expect(componentNodeIds(node({ $field: 'price.tone' }), [items, price]).ids).toEqual([
      'top',
    ]);
  });

  it('a repeat over a table inside an object has its columns (OB5)', () => {
    const filters = field('filters', {
      type: 'object',
      fields: [
        field('chips', {
          type: 'table',
          columns: [{ key: 'tone', options: ['x', 'y'] }],
        }),
      ],
    });
    expect(
      componentNodeIds(node({ $field: 'tone' }), [filters], ['filters.chips']).ids,
    ).toEqual(['x', 'y']);
  });

  it('a $field default that is itself an expression adds its candidates', () => {
    const id = {
      $field: 'kind',
      default: { $switch: 'kind', cases: { a: 'x' }, default: 'y' },
    };
    expect(componentNodeIds(node(id), [kind])).toEqual({
      ids: ['a', 'b', 'c', 'x', 'y'],
      open: false,
    });
  });

  it('a $switch gives the literal results in document order, an empty one is not a candidate', () => {
    const id = {
      $switch: 'kind',
      cases: { a: 'x', b: null, c: '', d: 'y', e: 'x' },
      default: 'z',
    };
    expect(componentNodeIds(node(id))).toEqual({ ids: ['x', 'y', 'z'], open: false });
  });

  it('a $if gives its results, which can be the other forms', () => {
    const id = {
      $if: { $has: 'k' },
      then: { $switch: 'kind', cases: { a: 'x' } },
      else: { $field: 'kind' },
    };
    expect(componentNodeIds(node(id), [kind])).toEqual({
      ids: ['x', 'a', 'b', 'c'],
      open: false,
    });
  });

  it('every other form is open', () => {
    const open = [
      { $concat: ['a', 'b'] },
      { $field: 'title' },
      { $field: 'missing' },
      { $switch: 'kind', cases: { a: { $field: 'kind' } } },
      { $field: 'kind', default: { $concat: ['x'] } },
      { $var: 'k' },
    ];
    const fields = [kind, field('title')];
    for (const id of open)
      expect(componentNodeIds(node(id), fields).open, JSON.stringify(id)).toBe(true);
  });

  it('inside a repeat the enum column shadows the field, and a column that is not an enum is open', () => {
    const items = field('items', {
      type: 'table',
      columns: [{ key: 'kind', options: ['row-a', 'row-b'] }, { key: 'name' }],
    });
    const fields = [kind, items];
    expect(componentNodeIds(node({ $field: 'kind' }), fields, ['items']).ids).toEqual([
      'row-a',
      'row-b',
    ]);
    expect(componentNodeIds(node({ $field: 'name' }), fields, ['items']).open).toBe(true);
    // outside the repeat the field is the top-level one
    expect(componentNodeIds(node({ $field: 'kind' }), fields).ids).toEqual([
      'a',
      'b',
      'c',
    ]);
  });
});

describe('resolvedFields', () => {
  it('carries the options of an enum and the columns of a table', () => {
    expect(
      resolvedFields([
        { key: 'kind', type: 'enum', options: ['a', 'b'] },
        {
          key: 'items',
          type: 'table',
          columns: [
            { key: 'k', type: 'enum', options: ['x'] },
            { key: 'n', type: 'string' },
          ],
        },
        { key: 'title', type: 'string' },
      ]),
    ).toEqual([
      { key: 'kind', type: 'enum', required: false, options: ['a', 'b'] },
      {
        key: 'items',
        type: 'table',
        required: false,
        columns: [{ key: 'k', options: ['x'] }, { key: 'n' }],
      },
      { key: 'title', type: 'string', required: false },
    ]);
  });
});

describe('attachResolvedComponents with a swapped id', () => {
  const file = (id: string, template: Record<string, unknown>): ComponentFile =>
    ({
      format: 'mapping-component',
      formatVersion: 4,
      id,
      name: id,
      size: { width: 10, height: 10 },
      template,
    }) as unknown as ComponentFile;
  const leaf = (id: string, fill = '#000000'): ComponentFile =>
    file(id, { type: 'frame', fill });
  const swapper = (): ComponentFile =>
    file('outer', {
      type: 'frame',
      children: [
        { type: 'component', id: { $switch: 'kind', cases: { a: 'one', b: 'two' } } },
      ],
    });
  const fieldsOf = (id: string): ResolvedComponentField[] | undefined =>
    id === 'outer'
      ? [{ key: 'kind', type: 'enum', required: false, options: ['a', 'b'] }]
      : [];
  const attach = (two: ComponentFile) =>
    attachResolvedComponents(
      new Map([
        ['outer', swapper()],
        ['one', leaf('one')],
        ['two', two],
      ]),
      fieldsOf,
    );

  it('attaches every candidate to the outer component', () => {
    const outer = attach(leaf('two')).get('outer')!;
    expect(Object.keys(outer.resolvedComponents ?? {}).sort()).toEqual(['one', 'two']);
  });

  it('an edit of a candidate that is not chosen gives the outer component a new identity', () => {
    const before = attach(leaf('two', '#111111')).get('outer')!;
    const after = attach(leaf('two', '#222222')).get('outer')!;
    expect(after).not.toBe(before);
    expect(after.resolvedComponents?.two?.component).not.toEqual(
      before.resolvedComponents?.two?.component,
    );
  });

  it('a cycle through a candidate leaves it out of every table', () => {
    const cyclic = file('two', {
      type: 'frame',
      children: [{ type: 'component', id: 'outer' }],
    });
    const outer = attach(cyclic).get('outer')!;
    expect(Object.keys(outer.resolvedComponents ?? {})).toEqual(['one']);
  });
});
