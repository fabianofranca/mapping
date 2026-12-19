import { describe, expect, it } from 'vitest';
import { ToolError } from '../../mcp/errors';
import { applySelect, parseSelect, wantedKeys } from '../../mcp/select';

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
