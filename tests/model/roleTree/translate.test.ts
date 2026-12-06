import { describe, expect, it } from 'vitest';
import { translateRoles, type RoleAnswer, type RoleNode } from '../../../src/model';
import { enumField, library, type TypeInput } from './support';

// The translation of a role tree (stage #3591, SP4, decision 21 to 23): each rule alone, on small inline
// specializations. The names are made up; no type or word is a case of the benchmark.

const run = (
  tree: RoleNode,
  types: readonly TypeInput[],
  classes?: Record<string, string>,
) =>
  translateRoles(
    tree,
    [library({ types })],
    classes === undefined ? {} : { containerClasses: classes },
  );

const typesOf = (answer: RoleAnswer) => answer.mapped.map((m) => m.type);

// A role with two types, a kind with one, and nothing else.
const ALPHA: TypeInput = { id: 'alpha', role: 'button' };
const BETA: TypeInput = { id: 'beta', role: 'button' };

describe('the candidates (decision 21, step 1)', () => {
  it('a role takes the types that have it', () => {
    const answer = run({ role: 'button' }, [{ id: 'other', role: 'link' }, ALPHA]);
    expect(typesOf(answer)).toEqual(['lib/alpha']);
    expect(answer.mapped[0]?.source).toBe('declared');
  });

  it('a kind takes the types that read as it, and its source is inferred', () => {
    const answer = run({ kind: 'card' }, [{ id: 'other' }, { id: 'card' }]);
    expect(typesOf(answer)).toEqual(['lib/card']);
    expect(answer.mapped[0]?.source).toBe('inferred');
  });

  it('a role read from the name is inferred', () => {
    const answer = run({ role: 'checkbox' }, [{ id: 'checkbox' }]);
    expect(answer.mapped[0]?.source).toBe('inferred');
  });

  it('a role and a kind need both', () => {
    const types: TypeInput[] = [
      { id: 'row', role: 'button' },
      { id: 'card', role: 'button' },
      { id: 'row-plain' },
    ];
    expect(typesOf(run({ role: 'button', kind: 'row' }, types))).toEqual(['lib/row']);
    expect(run({ role: 'link', kind: 'row' }, types).unmapped).toHaveLength(1);
  });

  it('a type without a component is not a candidate', () => {
    const answer = run({ role: 'button' }, [{ ...ALPHA, noComponent: true }, BETA]);
    expect(typesOf(answer)).toEqual(['lib/beta']);
  });

  it('containerClasses leaves out a type whose appliesIn names the set without the class', () => {
    const classes = [
      {
        id: 'size',
        name: 'Size',
        classes: [
          { id: 'compact', name: 'Compact' },
          { id: 'expanded', name: 'Expanded' },
        ],
      },
    ];
    const libs = library({
      types: [
        { ...ALPHA, appliesIn: { size: ['expanded'] } },
        { ...BETA, appliesIn: { size: ['compact'] } },
        { id: 'gamma', role: 'button' },
      ],
      containerClasses: classes,
    });
    const compact = translateRoles({ role: 'button' }, [libs], {
      containerClasses: { size: 'compact' },
    });
    expect(compact.mapped[0]?.type).toBe('lib/beta');
    expect(compact.mapped[0]?.alternatives?.map((a) => a.type)).toEqual(['lib/gamma']);
    const expanded = translateRoles({ role: 'button' }, [libs], {
      containerClasses: { size: 'expanded' },
    });
    expect(expanded.mapped[0]?.type).toBe('lib/alpha');
    expect(translateRoles({ role: 'button' }, [libs]).mapped[0]?.type).toBe('lib/alpha');
  });

  const sizeClasses = [
    {
      id: 'size',
      name: 'Size',
      classes: [
        { id: 'compact', name: 'Compact' },
        { id: 'expanded', name: 'Expanded' },
      ],
    },
  ];

  it('a given type that containerClasses leaves out is not in scope', () => {
    const libs = library({
      types: [{ id: 'side', appliesIn: { size: ['expanded'] } }],
      containerClasses: sizeClasses,
    });
    const compact = translateRoles({ type: 'side' }, [libs], {
      containerClasses: { size: 'compact' },
    });
    expect(compact.unmapped[0]?.reason).toBe('unknown-type');
    const expanded = translateRoles({ type: 'side' }, [libs], {
      containerClasses: { size: 'expanded' },
    });
    expect(expanded.mapped[0]).toMatchObject({ type: 'lib/side', source: 'given' });
  });

  it('a screen type that containerClasses leaves out does not switch the structural reading off', () => {
    const libs = library({
      types: [
        { id: 'screen-wide', appliesIn: { size: ['expanded'] } },
        { id: 'shell', fill: true, slots: ['body'] },
      ],
      containerClasses: sizeClasses,
    });
    const compact = translateRoles({ kind: 'screen' }, [libs], {
      containerClasses: { size: 'compact' },
    });
    expect(compact.mapped[0]).toMatchObject({ type: 'lib/shell', source: 'structure' });
    const expanded = translateRoles({ kind: 'screen' }, [libs], {
      containerClasses: { size: 'expanded' },
    });
    expect(expanded.mapped[0]).toMatchObject({ type: 'lib/screen-wide' });
  });

  it('an alternative whose type is undefined is read as the role it carries', () => {
    const tree = {
      role: 'searchbox',
      otherwise: [{ type: undefined, role: 'textbox' }],
    } as unknown as RoleNode;
    const answer = run(tree, [{ id: 'field', role: 'textbox' }]);
    expect(answer.mapped[0]).toMatchObject({ type: 'lib/field' });
    expect(answer.unmapped).toEqual([]);
  });

  it('the file order inside a library', () => {
    expect(typesOf(run({ role: 'button' }, [BETA, ALPHA]))).toEqual(['lib/beta']);
  });

  it('the parent library first, then the others in the applied order', () => {
    const one = library({
      id: 'one',
      types: [
        { id: 'panel', slots: ['body'] },
        { id: 'a1', role: 'button' },
      ],
    });
    const two = library({
      id: 'two',
      types: [
        { id: 'a2', role: 'button' },
        { id: 'tile', slots: ['body'] },
      ],
    });
    // A root takes the first library; under a `two` parent, the `two` type comes first.
    const root = translateRoles({ role: 'button' }, [one, two]);
    expect(typesOf(root)).toEqual(['one/a1']);
    const under = translateRoles({ type: 'two/tile', children: [{ role: 'button' }] }, [
      one,
      two,
    ]);
    expect(typesOf(under)).toEqual(['two/tile', 'two/a2']);
    const reversed = translateRoles({ role: 'button' }, [two, one]);
    expect(typesOf(reversed)).toEqual(['two/a2']);
  });
});

describe('the order (decision 21, step 2)', () => {
  const byField = {
    field: 'tone',
    high: ['bold'],
    medium: ['normal'],
    low: ['faint'],
  };
  const types: TypeInput[] = [
    { id: 'plain', role: 'button' },
    { id: 'strong', role: 'button', emphasis: 'high' },
    { id: 'quiet', role: 'button', emphasis: 'low' },
  ];

  it('the wanted emphasis level comes first, and none is left out', () => {
    const answer = run({ role: 'button', emphasis: 'high' }, types);
    expect(typesOf(answer)).toEqual(['lib/strong']);
    expect(answer.mapped[0]?.alternatives?.map((a) => a.type)).toEqual([
      'lib/plain',
      'lib/quiet',
    ]);
    expect(typesOf(run({ role: 'button', emphasis: 'low' }, types))).toEqual([
      'lib/quiet',
    ]);
  });

  it('the emphasis of a field counts when the field has the level', () => {
    const answer = run({ role: 'button', emphasis: 'low' }, [
      { id: 'plain', role: 'button' },
      {
        id: 'toned',
        role: 'button',
        emphasis: byField,
        fields: [enumField('tone', ['bold', 'normal', 'faint'])],
      },
    ]);
    expect(typesOf(answer)).toEqual(['lib/toned']);
  });

  it('the higher score of the query comes first', () => {
    const answer = run({ role: 'button', query: 'banana' }, [
      { id: 'plain', role: 'button' },
      { id: 'fruity', role: 'button', description: 'A banana for the button' },
    ]);
    expect(typesOf(answer)).toEqual(['lib/fruity']);
    expect(answer.mapped[0]?.alternatives?.map((a) => a.type)).toEqual(['lib/plain']);
  });

  it('a query that matches nothing leaves the order and excludes nothing', () => {
    const answer = run({ role: 'button', query: 'zzzz' }, [ALPHA, BETA]);
    expect(typesOf(answer)).toEqual(['lib/alpha']);
    expect(answer.mapped[0]?.alternatives?.map((a) => a.type)).toEqual(['lib/beta']);
  });

  it('the emphasis before the query when both are given', () => {
    const answer = run({ role: 'button', emphasis: 'high', query: 'banana' }, [
      { id: 'fruity', role: 'button', description: 'A banana for the button' },
      { id: 'strong', role: 'button', emphasis: 'high' },
    ]);
    expect(typesOf(answer)).toEqual(['lib/strong']);
  });

  it('the query orders the types that share the emphasis', () => {
    const answer = run({ role: 'button', emphasis: 'high', query: 'banana' }, [
      { id: 'strong', role: 'button', emphasis: 'high' },
      { id: 'strong-fruity', role: 'button', emphasis: 'high', description: 'banana' },
    ]);
    expect(typesOf(answer)).toEqual(['lib/strong-fruity']);
  });
});

describe('the fit (decision 21, step 3)', () => {
  const holder: TypeInput = { id: 'holder', slots: ['body'] };

  it('a node with children needs a type whose component has a slot', () => {
    const tree: RoleNode = { role: 'button', children: [{ role: 'link' }] };
    const answer = run(tree, [
      { ...ALPHA },
      { id: 'beta', role: 'button', slots: ['body'] },
      { id: 'l', role: 'link' },
    ]);
    expect(typesOf(answer)).toEqual(['lib/beta', 'lib/l']);
  });

  it('a child needs a slot of the parent that accepts its type', () => {
    const types: TypeInput[] = [
      {
        id: 'host',
        slots: [
          { id: 'only-a', accepts: ['a'] },
          { id: 'rest', accepts: ['b'] },
        ],
      },
      { id: 'a', role: 'button' },
      { id: 'b', role: 'link' },
    ];
    const answer = run(
      { type: 'host', children: [{ role: 'button' }, { role: 'link' }] },
      types,
    );
    expect(answer.trees[0]?.tree).toEqual({
      type: 'lib/host',
      children: [
        { type: 'lib/a', slot: 'only-a' },
        { type: 'lib/b', slot: 'rest' },
      ],
    });
  });

  it('a slot that is full takes no more: the next slot, or the next candidate', () => {
    const types: TypeInput[] = [
      { id: 'host', slots: [{ id: 'one', max: 1 }, { id: 'two' }] },
      ALPHA,
    ];
    const answer = run(
      {
        type: 'host',
        children: [{ role: 'button' }, { role: 'button' }, { role: 'button' }],
      },
      types,
    );
    expect(answer.trees[0]?.tree.children?.map((c) => c.slot)).toEqual([
      'one',
      'two',
      'two',
    ]);

    const onlyOne = run(
      { type: 'host', children: [{ role: 'button' }, { role: 'button' }] },
      [{ id: 'host', slots: [{ id: 'one', max: 1 }] }, ALPHA],
    );
    expect(onlyOne.unmapped).toHaveLength(1);
    expect(onlyOne.unmapped[0]).toMatchObject({
      node: 'tree.children[1]',
      reason: 'not-accepted',
    });
  });

  it('a type that no slot accepts moves to the next candidate', () => {
    const answer = run({ type: 'host', children: [{ role: 'button' }] }, [
      { id: 'host', slots: [{ id: 's', accepts: ['beta'] }] },
      ALPHA,
      BETA,
    ]);
    expect(typesOf(answer)).toEqual(['lib/host', 'lib/beta']);
  });

  it('slot is given only when the parent has more than one slot', () => {
    const single = run({ type: 'holder', children: [{ role: 'button' }] }, [
      holder,
      ALPHA,
    ]);
    expect(single.trees[0]?.tree.children?.[0]).toEqual({ type: 'lib/alpha' });
    const two = run({ type: 'two', children: [{ role: 'button' }] }, [
      { id: 'two', slots: ['x', 'y'] },
      ALPHA,
    ]);
    expect(two.trees[0]?.tree.children?.[0]).toEqual({ type: 'lib/alpha', slot: 'x' });
  });

  it('a child of another library only takes a slot with no accepts', () => {
    const host = library({
      id: 'host',
      types: [
        { id: 'alpha' },
        { id: 'box', slots: [{ id: 'closed', accepts: ['alpha'] }, { id: 'open' }] },
      ],
    });
    const other = library({ id: 'other', types: [{ id: 'alpha', role: 'button' }] });
    const answer = translateRoles({ type: 'host/box', children: [{ role: 'button' }] }, [
      host,
      other,
    ]);
    expect(answer.trees[0]?.tree.children?.[0]).toEqual({
      type: 'other/alpha',
      slot: 'open',
    });
  });

  it('a type with no loaded component has no slot', () => {
    const answer = run({ role: 'button', children: [{ role: 'link' }] }, [
      { id: 'a', role: 'button', slots: ['s'], unloaded: true },
      { id: 'l', role: 'link' },
    ]);
    expect(answer.unmapped[0]?.reason).toBe('no-slot');
  });
});

describe('the result node (decision 21, step 4)', () => {
  const toned: TypeInput = {
    id: 'toned',
    role: 'button',
    emphasis: { field: 'tone', high: ['bold', 'loud'], medium: ['normal'] },
    fields: [enumField('tone', ['bold', 'loud', 'normal', 'faint'])],
  };

  it('values hold the first option of the wanted level when the emphasis is by field', () => {
    const answer = run({ role: 'button', emphasis: 'high' }, [toned]);
    expect(answer.trees[0]?.tree).toEqual({
      type: 'lib/toned',
      values: { tone: 'bold' },
    });
    expect(answer.mapped[0]?.emphasis).toEqual({ asked: 'high', applied: true });
  });

  it('no values when the emphasis is the type own level or was not asked', () => {
    const level: TypeInput = { id: 'lv', role: 'button', emphasis: 'high' };
    const asked = run({ role: 'button', emphasis: 'high' }, [level]);
    expect(asked.trees[0]?.tree).toEqual({ type: 'lib/lv' });
    expect(asked.mapped[0]?.emphasis).toEqual({ asked: 'high', applied: true });
    const none = run({ role: 'button' }, [toned]);
    expect(none.trees[0]?.tree).toEqual({ type: 'lib/toned' });
    expect(none.mapped[0]?.emphasis).toBeUndefined();
  });

  it('applied is false when the type has no such level', () => {
    const answer = run({ role: 'button', emphasis: 'low' }, [toned]);
    expect(answer.trees[0]?.tree).toEqual({ type: 'lib/toned' });
    expect(answer.mapped[0]?.emphasis).toEqual({ asked: 'low', applied: false });
  });

  it('name is copied and children keep the input order', () => {
    const answer = run(
      {
        type: 'host',
        name: 'Home',
        children: [{ role: 'link', name: 'First' }, { role: 'button' }, { role: 'link' }],
      },
      [{ id: 'host', slots: ['s'] }, ALPHA, { id: 'l', role: 'link' }],
    );
    expect(answer.trees[0]?.tree).toEqual({
      type: 'lib/host',
      name: 'Home',
      children: [
        { type: 'lib/l', name: 'First' },
        { type: 'lib/alpha' },
        { type: 'lib/l' },
      ],
    });
  });

  it('has only keys of the tree format', () => {
    const answer = run({ role: 'button', emphasis: 'high', query: 'x', name: 'n' }, [
      toned,
    ]);
    const keys = Object.keys(answer.trees[0]?.tree ?? {});
    expect(
      keys.every((k) => ['type', 'values', 'name', 'slot', 'children'].includes(k)),
    ).toBe(true);
  });
});

describe('the substitute (decision 21, step 5)', () => {
  it('the alternatives are tried in order and the node says what it asked for', () => {
    const answer = run(
      {
        role: 'searchbox',
        emphasis: 'high',
        otherwise: [{ role: 'checkbox' }, { role: 'link' }],
      },
      [
        { id: 'l', role: 'link' },
        { id: 'c', role: 'checkbox' },
      ],
    );
    expect(answer.mapped).toEqual([
      {
        node: 'tree',
        to: 'trees[0].tree',
        type: 'lib/c',
        source: 'declared',
        substituteFor: { role: 'searchbox', emphasis: 'high' },
      },
    ]);
    expect(answer.counts).toMatchObject({ mapped: 1, substituted: 1, unmapped: 0 });
  });

  it('is not used when the node itself has a type', () => {
    const answer = run({ role: 'link', otherwise: [{ role: 'checkbox' }] }, [
      { id: 'l', role: 'link' },
      { id: 'c', role: 'checkbox' },
    ]);
    expect(answer.mapped[0]?.type).toBe('lib/l');
    expect(answer.mapped[0]?.substituteFor).toBeUndefined();
  });

  it('goes through the same candidates, order and fit', () => {
    const answer = run(
      {
        type: 'host',
        children: [
          {
            role: 'searchbox',
            otherwise: [{ role: 'link', emphasis: 'low' }, { role: 'link' }],
          },
        ],
      },
      [
        { id: 'host', slots: [{ id: 's', accepts: ['quiet'] }] },
        { id: 'loud', role: 'link' },
        { id: 'quiet', role: 'link', emphasis: 'low' },
      ],
    );
    expect(typesOf(answer)).toEqual(['lib/host', 'lib/quiet']);
  });

  it('an alternative that is a type is used when it exists, has a component and fits', () => {
    const types: TypeInput[] = [{ id: 'gone', noComponent: true }, { id: 'real' }];
    const used = run(
      {
        role: 'searchbox',
        otherwise: [{ type: 'nope' }, { type: 'gone' }, { type: 'real' }],
      },
      types,
    );
    expect(used.mapped[0]).toMatchObject({
      type: 'lib/real',
      source: 'given',
      substituteFor: { role: 'searchbox' },
    });
    expect(used.counts).toMatchObject({ substituted: 1, given: 1 });
  });

  it('no alternative fits: the node is unmapped for its own ask', () => {
    const answer = run({ role: 'searchbox', otherwise: [{ role: 'link' }] }, [ALPHA]);
    expect(answer.unmapped[0]).toMatchObject({
      node: 'tree',
      wanted: { role: 'searchbox' },
      reason: 'no-type',
    });
  });
});

describe('what stays unmapped (decision 21, step 6, and decision 23)', () => {
  it('no-type: no type has the role or the kind', () => {
    const answer = run({ role: 'searchbox', name: 'S' }, [ALPHA]);
    expect(answer.unmapped).toEqual([
      {
        node: 'tree',
        wanted: { role: 'searchbox' },
        reason: 'no-type',
        candidates: [],
        childrenTo: null,
      },
    ]);
    expect(answer.trees).toEqual([]);
    expect(answer.counts).toEqual({
      nodes: 1,
      mapped: 0,
      substituted: 0,
      given: 0,
      unmapped: 1,
    });
  });

  it('no-slot: the node has children and no candidate has a slot', () => {
    const answer = run({ role: 'button', children: [{ role: 'button' }] }, [ALPHA]);
    expect(answer.unmapped).toHaveLength(1);
    expect(answer.unmapped[0]).toMatchObject({
      node: 'tree',
      reason: 'no-slot',
      childrenTo: null,
    });
    // The child became a root.
    expect(answer.trees).toEqual([
      { tree: { type: 'lib/alpha' }, nodes: 1, from: 'tree.children[0]' },
    ]);
  });

  it('not-accepted: no slot of the parent takes a candidate', () => {
    const answer = run({ type: 'host', children: [{ role: 'button' }] }, [
      { id: 'host', slots: [{ id: 's', accepts: ['other'] }] },
      { id: 'other' },
      ALPHA,
    ]);
    expect(answer.unmapped).toEqual([
      {
        node: 'tree.children[0]',
        wanted: { role: 'button' },
        reason: 'not-accepted',
        candidates: [],
        childrenTo: null,
      },
    ]);
  });

  it('unknown-type: a type node nobody has', () => {
    const answer = run({ type: 'nope' }, [ALPHA]);
    expect(answer.unmapped[0]).toMatchObject({
      node: 'tree',
      wanted: { type: 'nope' },
      reason: 'unknown-type',
    });
  });

  it('the children go to the nearest translated ancestor, in their place in the order', () => {
    const answer = run(
      {
        type: 'host',
        children: [
          { role: 'link' },
          {
            role: 'searchbox',
            children: [
              { role: 'button' },
              { role: 'searchbox', children: [{ role: 'link' }] },
            ],
          },
          { role: 'link' },
        ],
      },
      [{ id: 'host', slots: ['s'] }, { id: 'l', role: 'link' }, ALPHA],
    );
    expect(answer.trees[0]?.tree).toEqual({
      type: 'lib/host',
      children: [
        { type: 'lib/l' },
        { type: 'lib/alpha' },
        { type: 'lib/l' },
        { type: 'lib/l' },
      ],
    });
    expect(answer.unmapped.map((u) => [u.node, u.childrenTo])).toEqual([
      ['tree.children[1]', 'trees[0].tree'],
      ['tree.children[1].children[1]', 'trees[0].tree'],
    ]);
    expect(answer.mapped.map((m) => [m.node, m.to])).toEqual([
      ['tree', 'trees[0].tree'],
      ['tree.children[0]', 'trees[0].tree.children[0]'],
      ['tree.children[1].children[0]', 'trees[0].tree.children[1]'],
      ['tree.children[1].children[1].children[0]', 'trees[0].tree.children[2]'],
      ['tree.children[2]', 'trees[0].tree.children[3]'],
    ]);
  });

  it('the children of an unmapped root become roots, each with its from', () => {
    const answer = run(
      { role: 'searchbox', children: [{ role: 'link' }, { role: 'button' }] },
      [ALPHA, { id: 'l', role: 'link' }],
    );
    expect(answer.trees).toEqual([
      { tree: { type: 'lib/l' }, nodes: 1, from: 'tree.children[0]' },
      { tree: { type: 'lib/alpha' }, nodes: 1, from: 'tree.children[1]' },
    ]);
    expect(answer.mapped.map((m) => m.to)).toEqual(['trees[0].tree', 'trees[1].tree']);
    expect(answer.unmapped[0]?.childrenTo).toBeNull();
  });

  it('counts the nodes of each tree', () => {
    const answer = run({ type: 'host', children: [{ role: 'link' }, { role: 'link' }] }, [
      { id: 'host', slots: ['s'] },
      { id: 'l', role: 'link' },
    ]);
    expect(answer.trees[0]?.nodes).toBe(3);
  });
});

describe('the candidates of an unmapped node (decision 23)', () => {
  const types: TypeInput[] = [
    { id: 'pane', slots: ['body'] },
    { id: 'stack', slots: ['parts'] },
    { id: 'strip', slots: ['parts'] },
    { id: 'crate', slots: ['parts'], description: 'holds the pieces' },
    { id: 'tag' },
  ];

  it('the matches of the search come first, in rank order, with the why of the search', () => {
    const answer = run({ role: 'searchbox', query: 'tag' }, types);
    expect(answer.unmapped[0]?.candidates).toEqual([
      { type: 'lib/tag', name: 'tag', why: '"tag" in name' },
    ]);
  });

  it('then, for a node with children, the types with a slot in file order', () => {
    const answer = run(
      { role: 'searchbox', query: 'pieces', children: [{ role: 'link' }] },
      types,
    );
    expect(answer.unmapped[0]?.candidates).toEqual([
      { type: 'lib/crate', name: 'crate', why: '"piece" in description' },
      { type: 'lib/pane', name: 'pane', why: 'has a slot' },
      { type: 'lib/stack', name: 'stack', why: 'has a slot' },
    ]);
  });

  it('at most three, and a type is listed once', () => {
    const answer = run(
      { role: 'searchbox', query: 'stack', children: [{ role: 'link' }] },
      types,
    );
    const listed = answer.unmapped[0]?.candidates.map((c) => c.type);
    expect(listed).toEqual(['lib/stack', 'lib/pane', 'lib/strip']);
  });

  it('only types that fit the place', () => {
    const answer = run(
      { type: 'host', children: [{ role: 'searchbox', children: [{ role: 'link' }] }] },
      [{ id: 'host', slots: [{ id: 's', accepts: ['pane'] }] }, ...types],
    );
    expect(answer.unmapped[0]?.candidates.map((c) => c.type)).toEqual(['lib/pane']);
  });

  it('an empty list is a valid answer', () => {
    const answer = run({ role: 'searchbox' }, [{ id: 'plain' }]);
    expect(answer.unmapped[0]?.candidates).toEqual([]);
  });

  it('the words of the role and the kind are read as words', () => {
    const answer = run({ role: 'searchbox', kind: 'list' }, [
      { id: 'search-box-thing', description: 'a thing' },
    ]);
    expect(answer.unmapped[0]?.candidates.map((c) => c.type)).toEqual([
      'lib/search-box-thing',
    ]);
  });
});

describe('a type node (decision 21)', () => {
  const types: TypeInput[] = [{ id: 'one' }, { id: 'host', slots: ['s'] }];

  it('is kept with source given, values and name as written', () => {
    const answer = run({ type: 'lib/one', name: 'N', values: { a: 'b', n: 2 } }, types);
    expect(answer.trees[0]?.tree).toEqual({
      type: 'lib/one',
      name: 'N',
      values: { a: 'b', n: 2 },
    });
    expect(answer.mapped[0]).toMatchObject({ source: 'given', type: 'lib/one' });
    expect(answer.mapped[0]?.alternatives).toBeUndefined();
    expect(answer.counts.given).toBe(1);
  });

  it('a bare id works', () => {
    expect(typesOf(run({ type: 'one' }, types))).toEqual(['lib/one']);
  });

  it('a bare id that two libraries have is the parent library, else the first applied', () => {
    const a = library({ id: 'a', types: [{ id: 'dup' }, { id: 'box', slots: ['s'] }] });
    const b = library({ id: 'b', types: [{ id: 'dup' }, { id: 'box2', slots: ['s'] }] });
    expect(typesOf(translateRoles({ type: 'dup' }, [a, b]))).toEqual(['a/dup']);
    expect(typesOf(translateRoles({ type: 'dup' }, [b, a]))).toEqual(['b/dup']);
    const under = translateRoles({ type: 'b/box2', children: [{ type: 'dup' }] }, [a, b]);
    expect(typesOf(under)).toEqual(['b/box2', 'b/dup']);
  });

  it('a type that exists without a component is unknown', () => {
    const answer = run({ type: 'gone' }, [{ id: 'gone', noComponent: true }]);
    expect(answer.unmapped[0]?.reason).toBe('unknown-type');
  });

  it('with children needs a slot, and under a parent needs a slot that takes it', () => {
    expect(
      run({ type: 'one', children: [{ type: 'one' }] }, types).unmapped[0]?.reason,
    ).toBe('no-slot');
    const answer = run({ type: 'closed', children: [{ type: 'one' }] }, [
      { id: 'closed', slots: [{ id: 's', accepts: ['host'] }] },
      ...types,
    ]);
    expect(answer.unmapped[0]).toMatchObject({
      node: 'tree.children[0]',
      reason: 'not-accepted',
    });
  });
});

describe('the kind screen by structure (decision 22)', () => {
  const shell: TypeInput = { id: 'shell', fill: true, slots: ['body'] };

  it('a library with no type of the kind reads the types that fill both axes and have a slot', () => {
    const answer = run({ kind: 'screen', children: [{ role: 'button' }] }, [
      { id: 'notfull', slots: ['body'] },
      { id: 'noslot', fill: true },
      shell,
      ALPHA,
    ]);
    expect(answer.mapped[0]).toMatchObject({ type: 'lib/shell', source: 'structure' });
    expect(typesOf(answer)).toEqual(['lib/shell', 'lib/alpha']);
  });

  it('a library where a type has the kind by its name does not use it', () => {
    const answer = run({ kind: 'screen' }, [{ id: 'screen' }, shell]);
    expect(answer.mapped[0]).toMatchObject({ type: 'lib/screen', source: 'inferred' });
    expect(answer.mapped[0]?.alternatives).toBeUndefined();
  });

  it('is decided per library', () => {
    const named = library({ id: 'named', types: [{ id: 'screen' }] });
    const bare = library({ id: 'bare', types: [shell] });
    const answer = translateRoles({ kind: 'screen' }, [named, bare]);
    expect(answer.mapped[0]).toMatchObject({ type: 'named/screen' });
    expect(answer.mapped[0]?.alternatives).toEqual([
      { type: 'bare/shell', name: 'shell' },
    ]);
  });

  it('no other kind or role has a structural reading', () => {
    expect(run({ kind: 'card' }, [shell]).unmapped[0]?.reason).toBe('no-type');
    expect(run({ role: 'heading' }, [shell]).unmapped[0]?.reason).toBe('no-type');
  });

  it('a role asked with the kind must be the type role too', () => {
    const roled: TypeInput = { id: 'roled', fill: true, slots: ['b'], role: 'heading' };
    expect(typesOf(run({ kind: 'screen', role: 'heading' }, [roled]))).toEqual([
      'lib/roled',
    ]);
    expect(run({ kind: 'screen', role: 'link' }, [roled]).unmapped).toHaveLength(1);
  });
});

describe('the answer (decision 23)', () => {
  const types: TypeInput[] = [
    {
      id: 'host',
      slots: ['s'],
      fields: [{ key: 'title', type: 'string', required: true }],
    },
    { id: 'a', role: 'button', fields: [enumField('tone', ['x', 'y'])] },
    { id: 'b', role: 'button' },
    { id: 'c', role: 'button' },
    { id: 'd', role: 'button' },
  ];
  const answer = run(
    {
      type: 'host',
      children: [{ role: 'button' }, { role: 'button' }, { type: 'nope' }],
    },
    types,
  );

  it('mapped has one entry per node kept, in the pre-order of the input', () => {
    expect(answer.mapped.map((m) => m.node)).toEqual([
      'tree',
      'tree.children[0]',
      'tree.children[1]',
    ]);
  });

  it('alternatives lists up to two other candidates that fit, in the candidates order', () => {
    expect(answer.mapped[1]?.alternatives).toEqual([
      { type: 'lib/b', name: 'b' },
      { type: 'lib/c', name: 'c' },
    ]);
  });

  it('types has one entry per type used, in the order of first use, with fields and slot ids', () => {
    expect(answer.types).toEqual([
      {
        type: 'lib/host',
        name: 'host',
        fields: [{ key: 'title', type: 'string', required: true }],
        slots: ['s'],
      },
      {
        type: 'lib/a',
        name: 'a',
        fields: [{ key: 'tone', type: 'enum', options: ['x', 'y'] }],
        slots: [],
      },
    ]);
  });

  it('counts and libraries', () => {
    expect(answer.counts).toEqual({
      nodes: 4,
      mapped: 3,
      substituted: 0,
      given: 1,
      unmapped: 1,
    });
    expect(answer.libraries).toEqual([{ spec: 'lib', name: 'Lib' }]);
  });
});

describe('deterministic and pure', () => {
  const types: TypeInput[] = [
    { id: 'host', slots: ['s'] },
    { id: 'a', role: 'button', emphasis: 'high' },
    { id: 'b', role: 'button' },
  ];
  const tree: RoleNode = {
    type: 'host',
    children: [{ role: 'button', emphasis: 'high', query: 'go' }, { type: 'nope' }],
  };

  it('the same input gives the same answer, twice and with the libraries rebuilt', () => {
    const first = run(tree, types);
    expect(run(tree, types)).toEqual(first);
    const lib = library({ types });
    expect(translateRoles(tree, [lib])).toEqual(translateRoles(tree, [lib]));
    expect(translateRoles(tree, [lib])).toEqual(first);
  });

  it('does not change the tree it is given', () => {
    const copy = structuredClone(tree);
    run(tree, types);
    expect(tree).toEqual(copy);
  });
});
