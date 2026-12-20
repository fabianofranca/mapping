import { describe, expect, it } from 'vitest';
import { ToolError } from '../../mcp/errors';
import {
  applySelect,
  parseSelect,
  pickNodeTree,
  type Selection,
  wantedKeys,
} from '../../mcp/select';

// Stage #5441, phase D1 (decisions 30 and 31): `select` shapes a read answer like the answer itself.

const KNOWN = ['marking', 'types', 'repos', 'tree', 'items'] as const;

const ANSWER = {
  marking: 'mapping://p/m/1',
  types: {
    'ds/button': { name: 'Button', symbol: 'ds.Button', params: { a: 1 }, notes: ['x'] },
    'ds/card': { name: 'Card', symbol: 'ds.Card', params: { b: 2 }, notes: [] },
  },
  repos: { compose: { url: 'https://example.test' } },
  tree: { annotations: [{ id: 1, args: ['a'], values: { v: 1 } }] },
  items: [
    { id: 'a', label: 'A', extra: 1 },
    { id: 'b', label: 'B', extra: 2 },
  ],
};

const refusal = (run: () => unknown): ToolError => {
  try {
    run();
  } catch (error) {
    if (error instanceof ToolError) return error;
    throw error;
  }
  throw new Error('did not throw');
};

describe('select', () => {
  it('without `select` the answer is the same object', () => {
    expect(applySelect(ANSWER, undefined, KNOWN)).toBe(ANSWER);
  });

  it('`true` keeps a key whole and drops the others', () => {
    expect(applySelect(ANSWER, { tree: true }, KNOWN)).toEqual({ tree: ANSWER.tree });
  });

  it('a nested object keeps only the keys selected inside it', () => {
    const answer = applySelect(ANSWER, { tree: { annotations: { id: true } } }, KNOWN);
    expect(answer).toEqual({ tree: { annotations: [{ id: 1 }] } });
  });

  it('applies the selection to each item when the value is a list', () => {
    const answer = applySelect(ANSWER, { items: { id: true, label: true } }, KNOWN);
    expect(answer).toEqual({
      items: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
    });
  });

  it('`"*"` selects inside every entry of an object keyed by id', () => {
    const answer = applySelect(
      ANSWER,
      { types: { '*': { symbol: true, params: true } } },
      KNOWN,
    );
    expect(answer).toEqual({
      types: {
        'ds/button': { symbol: 'ds.Button', params: { a: 1 } },
        'ds/card': { symbol: 'ds.Card', params: { b: 2 } },
      },
    });
  });

  it('a named entry beats `"*"` and `"*": true` keeps the rest whole', () => {
    const answer = applySelect(
      ANSWER,
      { types: { 'ds/button': { symbol: true }, '*': true } },
      KNOWN,
    );
    expect(answer).toEqual({
      types: { 'ds/button': { symbol: 'ds.Button' }, 'ds/card': ANSWER.types['ds/card'] },
    });
  });

  it('a nested key the data lacks is simply absent', () => {
    expect(applySelect(ANSWER, { items: { nothing: true } }, KNOWN)).toEqual({
      items: [{}, {}],
    });
    expect(applySelect({ marking: 'x' }, { tree: true, marking: true }, KNOWN)).toEqual({
      marking: 'x',
    });
  });

  it('keeps the keys that say the answer is incomplete, at the top of the answer only', () => {
    const answer = {
      items: [{ id: 'a', label: 'A', more: 'a field named like a completeness key' }],
      truncated: true,
      nextOffset: 50,
      more: true,
      omitted: [{ part: 'doc', bytes: 9 }],
      types: { x: { name: 'X', truncated: 'data', omitted: 'data' } },
    };
    expect(applySelect(answer, { items: { id: true } }, KNOWN)).toEqual({
      items: [{ id: 'a' }],
      truncated: true,
      nextOffset: 50,
      more: true,
      omitted: [{ part: 'doc', bytes: 9 }],
    });
    // Data inside a selected object is data: a field called `omitted` is not a completeness key.
    expect(applySelect(answer, { types: { '*': { name: true } } }, KNOWN)).toMatchObject({
      types: { x: { name: 'X' } },
    });
    expect(
      (
        applySelect(answer, { types: { '*': { name: true } } }, KNOWN).types as Record<
          string,
          object
        >
      ).x,
    ).toEqual({ name: 'X' });
  });

  it('a `__proto__` key is an ordinary key: never a wildcard, never lost', () => {
    const select = JSON.parse('{"types":{"__proto__":{"*":true}}}') as object;
    const answer = { types: { a: { name: 'A' } } };
    expect(applySelect(answer, select, KNOWN)).toEqual({ types: {} });
    const data = JSON.parse(
      '{"types":{"__proto__":{"name":"P"},"b":{"name":"B"}}}',
    ) as object;
    const kept = applySelect(data as never, { types: true }, KNOWN);
    expect(Object.keys(kept.types as object)).toEqual(['__proto__', 'b']);
    const picked = applySelect(data as never, { types: { '*': { name: true } } }, KNOWN);
    expect(Object.keys(picked.types as object)).toEqual(['__proto__', 'b']);
  });

  it('an unknown top-level key is `invalid-arguments` with `known`', () => {
    const error = refusal(() => applySelect(ANSWER, { tre: true }, KNOWN));
    expect(error.code).toBe('invalid-arguments');
    expect(error.details.known).toEqual([...KNOWN]);
    expect(error.message).toContain('tre');
  });

  it('an empty selection, at the top or inside a key, is `invalid-arguments` with `known`', () => {
    for (const select of [{}, { tree: {} }]) {
      const error = refusal(() => applySelect(ANSWER, select, KNOWN));
      expect(error.code).toBe('invalid-arguments');
      expect(error.details.known).toEqual([...KNOWN]);
    }
  });

  it('a value that is neither `true` nor an object is `invalid-arguments`', () => {
    for (const select of [
      { tree: false },
      { tree: 'yes' },
      'tree',
      ['tree'],
      null,
      true,
    ]) {
      expect(refusal(() => applySelect(ANSWER, select, KNOWN)).code).toBe(
        'invalid-arguments',
      );
    }
  });

  it('`wantedKeys` says which top-level parts to build', () => {
    expect(wantedKeys(undefined)('types')).toBe(true);
    const wanted = wantedKeys(parseSelect({ tree: true }, KNOWN));
    expect(wanted('tree')).toBe(true);
    expect(wanted('types')).toBe(false);
  });
});

// Stage #5492, phase C2 (decisions 26 and 27): a node selection reaches the whole tree and counts what it drops.

const node = (name: string, extra: Record<string, unknown> = {}) => ({
  ref: `mapping://p/m/${name}`,
  name,
  rect: { x: 0, y: 0, width: 1, height: 1 },
  ...extra,
});

const annotation = (label: string, extra: Record<string, unknown> = {}) => ({
  ref: `mapping://p/a/${label}`,
  type: 'ds/button',
  label,
  ...extra,
});

/** root > [a (annotation with a slot arg child `s` and a target child `t`), b]. */
const TREE = node('root', {
  annotations: [
    annotation('top', {
      args: [
        { field: 'text', name: 'text', value: 'x' },
        {
          name: 'content',
          slot: 'content',
          children: [node('s', { annotations: [annotation('inner')] })],
        },
      ],
      targets: [
        { field: 'f', label: 'L', annotation: annotation('tgt'), children: [node('t')] },
      ],
    }),
  ],
  children: [node('a'), node('b', { children: [node('c')] })],
});

const select = (value: unknown) => {
  const parsed = parseSelect({ tree: value }, ['tree']);
  const picked = (parsed as { tree: Selection }).tree;
  return pickNodeTree(TREE, picked);
};

describe('pickNodeTree', () => {
  it('`true` keeps the whole tree and counts nothing', () => {
    const result = select(true);
    expect(result.tree).toEqual(TREE);
    expect(result.omittedNodes).toBe(0);
  });

  it('applies the node selection at every level: children, slot arguments and targets', () => {
    const { tree, omittedNodes } = select({
      ref: true,
      annotations: { ref: true, args: true, targets: true },
    });
    expect(tree).toEqual({
      ref: 'mapping://p/m/root',
      annotations: [
        {
          ref: 'mapping://p/a/top',
          args: [
            { field: 'text', name: 'text', value: 'x' },
            {
              name: 'content',
              slot: 'content',
              children: [
                { ref: 'mapping://p/m/s', annotations: [{ ref: 'mapping://p/a/inner' }] },
              ],
            },
          ],
          targets: [
            {
              field: 'f',
              label: 'L',
              annotation: { ref: 'mapping://p/a/tgt', type: 'ds/button', label: 'tgt' },
              children: [{ ref: 'mapping://p/m/t' }],
            },
          ],
        },
      ],
      children: [
        { ref: 'mapping://p/m/a' },
        { ref: 'mapping://p/m/b', children: [{ ref: 'mapping://p/m/c' }] },
      ],
    });
    expect(omittedNodes).toBe(0);
  });

  it('a selection written under `children` is ignored: the list stays', () => {
    const { tree } = select({ ref: true, children: { name: true } });
    expect(tree).toEqual({
      ref: 'mapping://p/m/root',
      children: [
        { ref: 'mapping://p/m/a' },
        { ref: 'mapping://p/m/b', children: [{ ref: 'mapping://p/m/c' }] },
      ],
    });
  });

  it('counts the nodes of what `annotations` left out: slot children and target children, at any depth', () => {
    const { tree, omittedNodes } = select({ ref: true });
    expect(tree).toEqual({
      ref: 'mapping://p/m/root',
      children: [
        { ref: 'mapping://p/m/a' },
        { ref: 'mapping://p/m/b', children: [{ ref: 'mapping://p/m/c' }] },
      ],
    });
    expect(omittedNodes).toBe(2); // `s` (slot child) and `t` (target child)
  });

  it('counts the nodes of dropped `args` and dropped `targets`', () => {
    const noArgs = select({ ref: true, annotations: { ref: true, targets: true } });
    expect(noArgs.omittedNodes).toBe(1); // `s`
    const noTargets = select({ ref: true, annotations: { ref: true, args: true } });
    expect(noTargets.omittedNodes).toBe(1); // `t`
  });

  it('counts a dropped slot child together with its own descendants', () => {
    const deep = node('root', {
      annotations: [
        annotation('x', {
          args: [
            { name: 'c', slot: 'c', children: [node('s', { children: [node('s2')] })] },
          ],
        }),
      ],
    });
    const parsed = parseSelect({ tree: { ref: true, annotations: { ref: true } } }, [
      'tree',
    ]);
    const result = pickNodeTree(deep, (parsed as { tree: Selection }).tree);
    expect(result.omittedNodes).toBe(2);
  });

  it('counts the nodes of a target annotation the selection dropped', () => {
    const tree = node('root', {
      annotations: [
        annotation('x', {
          targets: [
            {
              field: 'f',
              annotation: annotation('tgt', {
                args: [{ name: 'c', slot: 'c', children: [node('s1'), node('s2')] }],
              }),
              children: [node('t')],
            },
          ],
        }),
      ],
    });
    const parsed = parseSelect(
      { tree: { ref: true, annotations: { ref: true, targets: { field: true } } } },
      ['tree'],
    );
    const result = pickNodeTree(tree, (parsed as { tree: Selection }).tree);
    expect(result.omittedNodes).toBe(2); // `s1` and `s2`; `t` stays (target children are structure)
  });
});
