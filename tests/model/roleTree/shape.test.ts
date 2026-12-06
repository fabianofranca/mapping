import { describe, expect, it } from 'vitest';
import {
  ROLE_TREE_KINDS,
  ROLE_TREE_ROLES,
  checkRoleTree,
  type RoleProblem,
} from '../../../src/model';

// The shape of a role tree (stage #3591, SP4, decisions 20 and 24): every problem at once, by node path, in
// pre-order and capped at 100; a valid tree gives none.

const problems = (tree: unknown): readonly RoleProblem[] => {
  const checked = checkRoleTree(tree);
  return checked.ok ? [] : checked.problems;
};

const one = (tree: unknown): RoleProblem => {
  const found = problems(tree);
  expect(found).toHaveLength(1);
  return found[0] as RoleProblem;
};

describe('a valid role tree', () => {
  it('gives no problem and the tree', () => {
    const tree = {
      kind: 'screen',
      name: 'Home',
      children: [
        { role: 'searchbox', otherwise: [{ role: 'textbox' }, { kind: 'column' }] },
        { type: 'lib/button', values: { label: 'Go' } },
        { kind: 'list', emphasis: 'low', query: 'rows of people', children: [] },
      ],
    };
    const checked = checkRoleTree(tree);
    expect(checked).toEqual({ ok: true, tree, nodes: 4 });
  });

  it('lists the roles without none, and the kinds of the vocabulary', () => {
    expect(ROLE_TREE_ROLES).toContain('button');
    expect(ROLE_TREE_ROLES).not.toContain('none');
    expect(ROLE_TREE_KINDS).toContain('screen');
    expect(ROLE_TREE_KINDS).toContain('list-item');
    expect(ROLE_TREE_KINDS).not.toContain('button');
  });
});

describe('the problems of a node', () => {
  it('a node that is not an object', () => {
    expect(one('x')).toEqual({ node: 'tree', message: 'must be an object' });
    expect(one(null)).toEqual({ node: 'tree', message: 'must be an object' });
    expect(one([])).toEqual({ node: 'tree', message: 'must be an object' });
    expect(one({ kind: 'screen', children: [3] })).toEqual({
      node: 'tree.children[0]',
      message: 'must be an object',
    });
  });

  it('an unknown key', () => {
    expect(one({ role: 'button', color: 'red', size: 3 })).toEqual({
      node: 'tree',
      message: 'unknown property: color, size',
    });
  });

  it('a key that is geometry', () => {
    for (const key of ['rect', 'at', 'width', 'height']) {
      expect(one({ role: 'button', [key]: 1 })).toEqual({
        node: 'tree',
        message: 'a role tree carries no geometry',
      });
    }
  });

  it('a slot', () => {
    expect(one({ role: 'button', slot: 'top' })).toEqual({
      node: 'tree',
      message: 'a role tree names no slot: the translation places each child',
    });
  });

  it('an alias', () => {
    for (const key of ['as', 'annotationAs']) {
      expect(one({ role: 'button', [key]: '$x' })).toEqual({
        node: 'tree',
        message: 'a role tree carries no alias',
      });
    }
  });

  it('neither type nor role nor kind', () => {
    expect(one({})).toEqual({
      node: 'tree',
      message: 'needs "type", "role" or "kind"',
    });
    expect(one({ emphasis: 'high' })).toEqual({
      node: 'tree',
      message: 'needs "type", "role" or "kind"',
    });
  });

  it('a type together with the role keys', () => {
    expect(one({ type: 'button', role: 'button', kind: 'row', emphasis: 'low' })).toEqual(
      {
        node: 'tree',
        message: '"type" excludes "role", "kind", "emphasis"',
      },
    );
    expect(one({ type: 'button', query: 'go' }).message).toBe('"type" excludes "query"');
    expect(one({ type: 'button', otherwise: [{ role: 'button' }] }).message).toBe(
      '"type" excludes "otherwise"',
    );
  });

  it('values on a node without a type', () => {
    expect(one({ role: 'button', values: { a: 'b' } })).toEqual({
      node: 'tree',
      message:
        '"values" only on a node with "type": fill the content in the translated tree',
    });
  });

  it('a role that is not a role, or is none', () => {
    expect(one({ role: 'dropdown' }).message).toBe('unknown role "dropdown"');
    expect(one({ role: 'none' }).message).toBe('unknown role "none"');
    expect(one({ role: 3 }).message).toBe('unknown role "3"');
  });

  it('a kind that is not a component kind', () => {
    expect(one({ kind: 'button' }).message).toBe('unknown kind "button"');
  });

  it('an emphasis that is not a level', () => {
    expect(one({ role: 'button', emphasis: 'strong' }).message).toBe(
      'must be "high", "medium" or "low"',
    );
  });

  it('a query that is empty or too long', () => {
    expect(one({ role: 'button', query: '' }).message).toBe('cannot be empty');
    expect(one({ role: 'button', query: '   ' }).message).toBe('cannot be empty');
    expect(one({ role: 'button', query: 'x'.repeat(201) }).message).toBe(
      'at most 200 characters',
    );
    expect(problems({ role: 'button', query: 'x'.repeat(200) })).toEqual([]);
  });

  it('otherwise that is not a list of 1 to 3', () => {
    for (const otherwise of ['x', []]) {
      expect(one({ role: 'button', otherwise }).message).toBe(
        'must be a list of 1 to 3 alternatives',
      );
    }
    const four = Array.from({ length: 4 }, () => ({ role: 'link' }));
    expect(one({ role: 'button', otherwise: four }).message).toBe(
      'must be a list of 1 to 3 alternatives',
    );
  });

  it('a name that is not text and children that is not a list', () => {
    expect(one({ role: 'button', name: 3 }).message).toBe('must be text');
    expect(one({ role: 'button', children: {} }).message).toBe('must be a list');
  });
});

describe('the alternatives of otherwise', () => {
  it('have the problems of their own keys, at their own path', () => {
    expect(
      problems({
        kind: 'column',
        children: [
          { role: 'button', otherwise: [{ role: 'link' }, { role: 'dropdown' }, 3] },
        ],
      }),
    ).toEqual([
      { node: 'tree.children[0].otherwise[1]', message: 'unknown role "dropdown"' },
      { node: 'tree.children[0].otherwise[2]', message: 'must be an object' },
    ]);
  });

  it('are a type or a role, a kind: neither is a problem', () => {
    expect(one({ role: 'button', otherwise: [{ emphasis: 'low' }] })).toEqual({
      node: 'tree.otherwise[0]',
      message: 'needs "type", "role" or "kind"',
    });
    expect(problems({ role: 'button', otherwise: [{ type: 'lib/link' }] })).toEqual([]);
  });

  it('have no children, otherwise or name', () => {
    const message = 'an alternative has no "children", "otherwise" or "name"';
    for (const extra of [
      { children: [] },
      { otherwise: [{ role: 'link' }] },
      { name: 'a' },
    ]) {
      expect(one({ role: 'button', otherwise: [{ role: 'link', ...extra }] })).toEqual({
        node: 'tree.otherwise[0]',
        message,
      });
    }
  });

  it('have no values and no geometry', () => {
    expect(
      one({ role: 'button', otherwise: [{ type: 'a', values: { x: 1 } }] }).message,
    ).toBe('unknown property: values');
    expect(one({ role: 'button', otherwise: [{ role: 'link', rect: 1 }] }).message).toBe(
      'a role tree carries no geometry',
    );
  });

  it('a type excludes the role keys', () => {
    expect(
      one({ role: 'button', otherwise: [{ type: 'a', role: 'link' }] }).message,
    ).toBe('"type" excludes "role"');
  });
});

describe('every problem at once', () => {
  const tree = {
    kind: 'screen',
    rect: [0, 0, 1, 1],
    children: [
      { role: 'nope', children: [{ kind: 'nope' }] },
      { role: 'button', otherwise: [{ role: 'nope' }], name: 1 },
    ],
  };

  it('in pre-order, with the path of each node', () => {
    expect(problems(tree).map((p) => `${p.node}: ${p.message}`)).toEqual([
      'tree: a role tree carries no geometry',
      'tree.children[0]: unknown role "nope"',
      'tree.children[0].children[0]: unknown kind "nope"',
      'tree.children[1]: must be text',
      'tree.children[1].otherwise[0]: unknown role "nope"',
    ]);
  });

  it('a valid tree after the fixes gives none', () => {
    expect(
      checkRoleTree({ kind: 'screen', children: [{ role: 'button', name: 'a' }] }).ok,
    ).toBe(true);
  });

  it('caps at 100 and counts the rest', () => {
    const children = Array.from({ length: 150 }, () => ({ role: 'nope' }));
    const checked = checkRoleTree({ kind: 'column', children });
    if (checked.ok) throw new Error('expected problems');
    expect(checked.problems).toHaveLength(100);
    expect(checked.omitted).toBe(50);
    expect(checked.problems[0]).toEqual({
      node: 'tree.children[0]',
      message: 'unknown role "nope"',
    });
  });
});

describe('the limits', () => {
  it('more than 1,000 nodes, with the count and the limit', () => {
    const children = Array.from({ length: 1000 }, () => ({ role: 'button' }));
    const found = problems({ kind: 'column', children });
    expect(found).toHaveLength(1);
    expect(found[0]?.node).toBe('tree');
    expect(found[0]?.message).toMatch(
      /^the tree has 1001 nodes; a tree has at most 1000/,
    );
  });

  it('more than 32 levels, with the count and the limit', () => {
    let tree: Record<string, unknown> = { kind: 'column' };
    for (let i = 0; i < 32; i++) tree = { kind: 'column', children: [tree] };
    const found = problems(tree);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toBe('the tree has 33 levels; a tree has at most 32');
  });

  it('exactly the limits is valid', () => {
    let tree: Record<string, unknown> = { kind: 'column' };
    for (let i = 0; i < 31; i++) tree = { kind: 'column', children: [tree] };
    expect(checkRoleTree(tree).ok).toBe(true);
  });
});
