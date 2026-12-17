import { describe, expect, it } from 'vitest';
import {
  appliesInAllows,
  searchComponents,
  type SearchLibrary,
} from '../../../src/model';
import { makeSpec } from './support';

// The score, the order and the answer the Catalog reads (stage #3588, FC3, decisions 12 and 13; stage
// #5409, C2, decision 26), with small inline specializations: each rule alone.

const lib = (
  types: Record<string, unknown>[],
  extra: Record<string, unknown> = {},
): SearchLibrary => ({ spec: makeSpec(types, extra) });

const ids = (libraries: SearchLibrary[], query: string) =>
  searchComponents(libraries, { query }).matches.map((m) => m.type);

const weight = (match: { why: readonly { weight: number }[] }) =>
  match.why.reduce((sum, w) => sum + w.weight, 0);

describe('the score', () => {
  it('is the sum of the highest weight of each unit; a type with score 0 is left out', () => {
    const l = lib([
      { id: 'alpha', name: 'Alpha', description: 'a sturdy beam' },
      { id: 'beta', name: 'Beta', description: 'a sturdy beam, also a lantern' },
      { id: 'gamma', name: 'Gamma' },
    ]);
    const result = searchComponents([l], { query: 'sturdy lantern' });
    expect(result.matches.map((m) => [m.type, weight(m)])).toEqual([
      ['lib/beta', 6],
      ['lib/alpha', 3],
    ]);
    expect(result.matches[0]!.why).toEqual([
      { words: 'sturdy', in: 'description', weight: 3 },
      { words: 'lantern', in: 'description', weight: 3 },
    ]);
  });

  it('counts one unit once, with its highest weight', () => {
    const l = lib([{ id: 'alpha', name: 'Alpha', description: 'alpha alpha alpha' }]);
    expect(weight(searchComponents([l], { query: 'alpha' }).matches[0]!)).toBe(6);
  });

  it('answers a match with its type and its why only', () => {
    const l = lib([{ id: 'alpha', name: 'Alpha' }]);
    expect(searchComponents([l], { query: 'alpha' }).matches).toEqual([
      { type: 'lib/alpha', why: [{ words: 'alpha', in: 'name', weight: 6 }] },
    ]);
  });
});

describe('a repeated word', () => {
  it('counts once in the score, the units and the why', () => {
    const l = lib([{ id: 'alpha', name: 'Alpha', description: 'a sturdy beam' }]);
    const once = searchComponents([l], { query: 'alpha' });
    const repeated = searchComponents([l], { query: 'alpha alpha Alpha' });
    expect(weight(repeated.matches[0]!)).toBe(weight(once.matches[0]!));
    expect(repeated.matches[0]!.why).toEqual(once.matches[0]!.why);
    expect(repeated.interpreted).toEqual(once.interpreted);
  });
});

describe('the order', () => {
  it('sorts by score, descending', () => {
    const l = lib([
      { id: 'a', name: 'A', description: 'zebra' },
      { id: 'b', name: 'Zebra' },
    ]);
    expect(ids([l], 'zebra')).toEqual(['lib/b', 'lib/a']);
  });

  it('breaks a tie of the score by the number of matched units', () => {
    // `one` matches two units of 3 (= 6): `two` matches one unit of 6.
    const l = lib([
      { id: 'one', name: 'One', description: 'red apple' },
      { id: 'two', name: 'Red' },
    ]);
    const result = searchComponents([l], { query: 'red apple' });
    expect(result.matches.map((m) => [m.type, weight(m), m.why.length])).toEqual([
      ['lib/one', 6, 2],
      ['lib/two', 6, 1],
    ]);
  });

  it('breaks a tie by the applied order of the library, then by the file order of the type', () => {
    const first = lib([
      { id: 'x', name: 'Shape' },
      { id: 'y', name: 'Shape' },
    ]);
    const second = {
      spec: makeSpec([{ id: 'z', name: 'Shape' }], { id: 'other', name: 'Other' }),
    };
    expect(ids([first, second], 'shape')).toEqual(['lib/x', 'lib/y', 'other/z']);
    expect(ids([second, first], 'shape')).toEqual(['other/z', 'lib/x', 'lib/y']);
  });

  it('is the same answer every time', () => {
    const l = lib([
      { id: 'x', name: 'Shape' },
      { id: 'y', name: 'Shape' },
    ]);
    const first = searchComponents([l], { query: 'shape' });
    expect(searchComponents([l], { query: 'shape' })).toEqual(first);
  });

  it('answers every match: nothing is cut', () => {
    const many = lib(
      Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, name: 'Shape' })),
    );
    expect(ids([many], 'shape')).toHaveLength(30);
  });
});

describe('unmatched', () => {
  const l = lib([
    { id: 'alpha', name: 'Alpha' },
    { id: 'beta', name: 'Beta', description: 'a lantern' },
  ]);

  it('lists a unit that matches no type of the library', () => {
    const result = searchComponents([l], { query: 'alpha zzzqqq' });
    expect(result.unmatched).toEqual(['zzzqqq']);
    expect(result.matches.map((m) => m.type)).toEqual(['lib/alpha']);
  });

  it('is empty when every unit matches some type', () => {
    expect(searchComponents([l], { query: 'alpha lantern' }).unmatched).toEqual([]);
  });
});

describe('a query without a question', () => {
  const l = lib([{ id: 'card', name: 'Card' }]);

  it('with no query answers nothing', () => {
    expect(searchComponents([l], {})).toEqual({
      interpreted: [],
      unmatched: [],
      matches: [],
    });
  });

  it('with stop words only answers no match and no units', () => {
    const result = searchComponents([l], { query: 'the of how is' });
    expect(result.interpreted).toEqual([]);
    expect(result.unmatched).toEqual([]);
    expect(result.matches).toEqual([]);
  });
});

describe('the answer', () => {
  it('interprets the question in units, with what each read', () => {
    const l = lib([{ id: 'action', name: 'Action' }]);
    const result = searchComponents([l], { query: 'the main action of the zebra' });
    expect(result.interpreted).toEqual([
      { words: 'main', reads: [{ kind: 'emphasis', id: 'high' }] },
      { words: 'action', reads: [{ kind: 'role', id: 'button' }] },
      { words: 'zebra' },
    ]);
    expect(result.unmatched).toEqual(['main', 'zebra']);
  });

  it('only searches the types that have a component', () => {
    const l: SearchLibrary = {
      spec: makeSpec([
        { id: 'drawn', name: 'Shape' },
        { id: 'plain', name: 'Shape', component: undefined },
      ]),
    };
    expect(ids([l], 'shape')).toEqual(['lib/drawn']);
  });
});

describe('appliesInAllows (the pattern list and the pattern preview use it)', () => {
  const appliesIn = { size: ['compact'] };

  it('leaves out what names the set without the class, and keeps the rest', () => {
    expect(appliesInAllows(appliesIn, { size: 'compact' })).toBe(true);
    expect(appliesInAllows(appliesIn, { size: 'large' })).toBe(false);
    expect(appliesInAllows(appliesIn, { shape: 'round' })).toBe(true);
    expect(appliesInAllows(undefined, { size: 'large' })).toBe(true);
    expect(appliesInAllows(appliesIn, undefined)).toBe(true);
  });

  it('reads own keys only: a set id such as `constructor` is not a set the entry names', () => {
    expect(appliesInAllows(appliesIn, { constructor: 'x' })).toBe(true);
    expect(appliesInAllows(appliesIn, { toString: 'x' })).toBe(true);
  });
});
