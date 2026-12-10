import { describe, expect, it } from 'vitest';
import {
  MAX_TREE_DEPTH,
  MAX_TREE_NODES,
  NODE_KEYS,
  checkIntentTree,
  scanIntentTree,
  nodePath,
} from '../../src/model/intentTree';

// The shape of an intent tree (`docs/TREE-FORMAT.md`, "The node"): the check by node path, with every
// problem at once, and the limits of a tree. Pure: no project, no library.

type Json = Record<string, unknown>;

function problems(tree: unknown) {
  return checkIntentTree(tree).problems;
}

/** A chain of `levels` nested nodes (the root is the first level). */
function chain(levels: number): Json {
  let node: Json = { type: 'ui/label' };
  for (let level = 1; level < levels; level++)
    node = { type: 'ui/column', children: [node] };
  return node;
}

/** A root with `count - 1` leaf children (`count` nodes in all). */
function wide(count: number): Json {
  return {
    type: 'ui/column',
    children: Array.from({ length: count - 1 }, () => ({ type: 'ui/label' })),
  };
}

describe('node paths', () => {
  it('names the root `tree` and its descendants by index', () => {
    expect(nodePath('tree', 1)).toBe('tree.children[1]');
    expect(nodePath(nodePath('tree', 1), 0)).toBe('tree.children[1].children[0]');
  });
});

describe('checkIntentTree: the shape', () => {
  it('accepts a tree and lists its nodes in pre-order with their paths', () => {
    const result = checkIntentTree({
      type: 'ui/screen',
      children: [
        { type: 'ui/column', children: [{ type: 'ui/label' }, { type: 'ui/label' }] },
        { type: 'ui/button', values: { label: 'Go' }, name: 'Go', slot: 'bottom' },
      ],
    });
    expect(result.problems).toEqual([]);
    expect(result.nodes.map((n) => n.path)).toEqual([
      'tree',
      'tree.children[0]',
      'tree.children[0].children[0]',
      'tree.children[0].children[1]',
      'tree.children[1]',
    ]);
    expect(result.nodes.map((n) => n.parent)).toEqual([null, 0, 1, 1, 0]);
    expect(result.nodes[4]).toMatchObject({
      type: 'ui/button',
      values: { label: 'Go' },
      name: 'Go',
      slot: 'bottom',
      childCount: 0,
    });
    expect(result.omitted).toBe(0);
  });

  it('accepts every key of the node, and an empty `children` as none', () => {
    const tree = {
      type: 'ui/button',
      values: {},
      name: null,
      slot: 's',
      as: '$b',
      annotationAs: '$a',
      children: [],
    };
    expect(problems(tree)).toEqual([]);
    expect(checkIntentTree(tree).nodes[0]!.childCount).toBe(0);
  });

  it.each([
    ['null', null],
    ['a list', []],
    ['a number', 3],
    ['a text', 'ui/screen'],
  ])('refuses a root that is %s', (_label, tree) => {
    expect(problems(tree)).toEqual([
      expect.objectContaining({ node: 'tree', code: 'invalid-arguments' }),
    ]);
  });

  it('refuses a child that is not an object, at its own path', () => {
    const found = problems({
      type: 'ui/column',
      children: [{ type: 'ui/label' }, 'x', null],
    });
    expect(found.map((p) => [p.node, p.code])).toEqual([
      ['tree.children[1]', 'invalid-arguments'],
      ['tree.children[2]', 'invalid-arguments'],
    ]);
  });

  it('refuses an unknown key and says that a `rect` is geometry', () => {
    const found = problems({
      type: 'ui/column',
      children: [{ type: 'ui/label', rect: { x: 0, y: 0, width: 1, height: 1 } }],
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      node: 'tree.children[0]',
      code: 'invalid-arguments',
    });
    expect(found[0]!.message).toContain('`rect`');
    expect(found[0]!.message).toContain('no geometry');
  });

  it.each(['constructor', 'toString', 'hasOwnProperty', '__proto__'])(
    'an inherited object member (%s) is an unknown key, not a crash',
    (key) => {
      const node = JSON.parse(`{"type":"ui/label","${key}":1}`) as unknown;
      const [found] = problems(node);
      expect(found).toMatchObject({ node: 'tree', code: 'invalid-arguments' });
      expect(found!.message).toContain(`\`${key}\``);
    },
  );

  it('lists the keys of a node in the message of any other unknown key', () => {
    const [found] = problems({ type: 'ui/label', width: 10 });
    expect(found).toMatchObject({ node: 'tree', code: 'invalid-arguments' });
    expect(found!.message).toContain('`width`');
    expect(found!.message).toContain('annotationAs');
  });

  it.each([
    ['missing', undefined],
    ['a number', 1],
    ['empty', ''],
    ['null', null],
  ])('refuses a `type` that is %s', (_label, type) => {
    const node: Json = type === undefined ? {} : { type };
    expect(problems(node)).toEqual([
      expect.objectContaining({ node: 'tree', code: 'invalid-arguments' }),
    ]);
  });

  it.each([
    ['values', [1]],
    ['values', 'x'],
    ['values', null],
    ['name', 3],
    ['slot', 3],
    ['as', 3],
    ['annotationAs', {}],
    ['children', {}],
    ['children', 'x'],
    ['children', null],
  ])('refuses `%s` of the wrong type (%j)', (key, value) => {
    expect(problems({ type: 'ui/label', [key]: value })).toEqual([
      expect.objectContaining({ node: 'tree', code: 'invalid-arguments' }),
    ]);
    expect(problems({ type: 'ui/label', [key]: value })[0]!.message).toContain(
      `\`${key}\``,
    );
  });

  it('lists every problem at once, each at its node', () => {
    const found = problems({
      type: 'ui/column',
      name: 3,
      children: [
        { type: 'ui/label', rect: {} },
        { type: 'ui/column', children: [{ type: 7 }, 'x'] },
        { type: 'ui/label', children: 'no' },
      ],
    });
    expect(found.map((p) => p.node)).toEqual([
      'tree',
      'tree.children[0]',
      'tree.children[1].children[0]',
      'tree.children[1].children[1]',
      'tree.children[2]',
    ]);
  });

  it('gives the same result for the parsed content of a file', () => {
    const tree = {
      type: 'ui/column',
      name: 3,
      children: [
        { type: 'ui/label', rect: {} },
        { type: 'ui/label', children: [1] },
      ],
    };
    const fromFile = JSON.parse(JSON.stringify(tree)) as unknown;
    expect(checkIntentTree(fromFile)).toEqual(checkIntentTree(tree));
  });
});

describe('checkIntentTree: the limits', () => {
  it('takes 1,000 nodes and refuses 1,001, at the operation (no node)', () => {
    expect(MAX_TREE_NODES).toBe(1000);
    expect(problems(wide(1000))).toEqual([]);
    const found = problems(wide(1001));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ code: 'invalid-arguments' });
    expect(found[0]!.node).toBeUndefined();
    expect(found[0]!.details).toMatchObject({ nodes: 1001, limit: 1000 });
    expect(found[0]!.message).toContain('1001');
    expect(found[0]!.message).toContain('1000');
  });

  it('takes 32 levels and refuses 33, at the operation (no node)', () => {
    expect(MAX_TREE_DEPTH).toBe(32);
    expect(problems(chain(32))).toEqual([]);
    const found = problems(chain(33));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ code: 'invalid-arguments' });
    expect(found[0]!.node).toBeUndefined();
    expect(found[0]!.details).toMatchObject({ levels: 33, limit: 32 });
  });

  it('creates no node list for a tree over a limit', () => {
    expect(checkIntentTree(wide(1001)).nodes).toEqual([]);
  });

  it('walks a very deep tree without overflowing the stack', () => {
    const found = problems(chain(20_000));
    expect(found.map((p) => Object.keys(p.details ?? {}).join())).toEqual([
      'nodes,limit',
      'levels,limit',
    ]);
    expect(found[1]!.details).toMatchObject({ levels: 20_000 });
  });
});

describe('checkIntentTree: the cap', () => {
  it('keeps 100 problems and ends with one entry that counts the ones left out', () => {
    const tree = {
      type: 'ui/column',
      children: Array.from({ length: 150 }, () => ({ type: 'ui/label', rect: {} })),
    };
    const result = checkIntentTree(tree);
    expect(result.problems).toHaveLength(101);
    expect(result.problems[99]!.node).toBe('tree.children[99]');
    const last = result.problems[100]!;
    expect(last.code).toBe('invalid-arguments');
    expect(last.node).toBeUndefined();
    expect(last.details).toMatchObject({ omitted: 50 });
    expect(last.message).toContain('50');
    expect(result.omitted).toBe(50);
  });

  it('adds no last entry at exactly 100 problems', () => {
    const tree = {
      type: 'ui/column',
      children: Array.from({ length: 100 }, () => ({ type: 'ui/label', rect: {} })),
    };
    const result = checkIntentTree(tree);
    expect(result.problems).toHaveLength(100);
    expect(result.omitted).toBe(0);
  });
});

describe('the node key `ref` (the update of a tree, decision 7 of #3609)', () => {
  const tree = {
    type: 'ui/column',
    ref: 'm1',
    children: [{ type: 'ui/label', ref: 'm2' }],
  };

  it('is one of the node keys', () => {
    expect(NODE_KEYS).toContain('ref');
  });

  it('is refused by the creation, at every node that carries it', () => {
    const result = checkIntentTree(tree);
    expect(result.problems.map((p) => [p.node, p.code])).toEqual([
      ['tree', 'invalid-arguments'],
      ['tree.children[0]', 'invalid-arguments'],
    ]);
    expect(result.problems[0]!.message).toBe(
      '`ref` names an existing instance: use update_tree to change it',
    );
    expect(result.nodes.every((node) => node.ref === undefined)).toBe(true);
  });

  it('is not among the keys an unknown-key message offers, unless the scan allows it', () => {
    const unknown = { type: 'a/b', nope: 1 };
    expect(checkIntentTree(unknown).problems[0]!.message).not.toContain('`ref`');
    expect(
      scanIntentTree(unknown, 'tree', { allowRef: true }).problems[0]!.message,
    ).toContain('`ref`');
  });

  it('is read when the scan allows it', () => {
    const scan = scanIntentTree(tree, 'tree', { allowRef: true });
    expect(scan.problems).toEqual([]);
    expect(scan.nodes.map((node) => node.ref)).toEqual(['m1', 'm2']);
  });

  it('must be a text that is not empty', () => {
    const scan = scanIntentTree({ type: 'a/b', ref: 3 }, 'tree', { allowRef: true });
    expect(scan.problems).toHaveLength(1);
    expect(scan.problems[0]).toMatchObject({
      node: 'tree',
      details: { key: 'ref' },
    });
    expect(scan.nodes[0]!.ref).toBeUndefined();
  });
});
