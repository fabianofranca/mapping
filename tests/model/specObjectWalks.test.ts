// `object` fields (`formatVersion` 35) in the per-field walks: the `$tokens` expansion and checks of
// `suggestions` and of `completion` reach the inner fields of an object, at any level and as a table column.
import { describe, expect, it } from 'vitest';
import { parseSpec, type Spec } from '../../src/model/spec';
import { serializeSpec } from '../../src/model/serialization';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const TOKENS = {
  axes: { theme: ['light', 'dark'] },
  values: {
    home: { $value: 'Home', $group: 'icon' },
    search: { $value: 'Search', $group: 'icon' },
    btn: { $value: 'btn', $group: 'css' },
  },
};

const GROUP = { $tokens: 'icon' };
const COMPLETION = { rules: [{ after: '<(\\w*)', items: [{ $tokens: 'css' }, 'div'] }] };

/** One type whose `fields` are given; version 35 (the `object` type). */
function spec(fields: Json[]): Json {
  return {
    format: 'mapping-spec',
    formatVersion: 35,
    id: 's',
    name: 'S',
    version: 1,
    tokens: TOKENS,
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [{ id: 't', name: 'T', fields }],
      },
    ],
  };
}

const TOP = 'layers[0].annotationTypes[0].fields[0]';

const parsed = (raw: unknown): Spec => {
  const r = parseSpec(raw);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.spec;
};

const errorsOf = (raw: unknown): string[] => {
  const r = parseSpec(raw);
  return r.ok ? [] : r.errors;
};

/** Walks `fields`/`columns` keys: `at(spec, 'a', 'b')` is the field `b` inside `a`. */
function inner(s: Spec, ...keys: string[]): Json {
  let list: Json[] = s.layers[0]?.annotationTypes[0]?.fields as unknown as Json[];
  let found: Json = {};
  for (const key of keys) {
    found = list.find((f) => f.key === key) as Json;
    list = (found.fields ?? found.columns ?? []) as Json[];
  }
  return found;
}

const wrap = (fields: Json[]): Json[] => [{ key: 'obj', type: 'object', fields }];

describe('suggestions with $tokens inside objects', () => {
  it('expands an inner string field and keeps the written list', () => {
    const s = parsed(
      spec(wrap([{ key: 'icon', type: 'string', suggestions: ['A', GROUP] }])),
    );
    const field = inner(s, 'obj', 'icon');
    expect(field.suggestions).toEqual(['A', 'Home', 'Search']);
    expect(field.suggestionsSource).toEqual(['A', GROUP]);
  });

  it('expands at every level of nested objects and in an object column of a table', () => {
    const s = parsed(
      spec([
        ...wrap([
          {
            key: 'deeper',
            type: 'object',
            fields: [{ key: 'icon', type: 'string', suggestions: [GROUP] }],
          },
        ]),
        {
          key: 'rows',
          type: 'table',
          columns: [
            {
              key: 'price',
              type: 'object',
              fields: [{ key: 'unit', type: 'string', suggestions: [GROUP] }],
            },
          ],
        },
      ]),
    );
    expect(inner(s, 'obj', 'deeper', 'icon').suggestions).toEqual(['Home', 'Search']);
    expect(inner(s, 'rows', 'price', 'unit').suggestions).toEqual(['Home', 'Search']);
  });

  it('serializes back the written form', () => {
    const raw = spec(wrap([{ key: 'icon', type: 'string', suggestions: [GROUP] }]));
    const written = JSON.parse(serializeSpec(parsed(raw))) as Json;
    expect(written.layers[0].annotationTypes[0].fields[0].fields[0].suggestions).toEqual([
      GROUP,
    ]);
  });

  it('reports a group with no token at the inner field path', () => {
    const errors = errorsOf(
      spec(wrap([{ key: 'icon', type: 'string', suggestions: [{ $tokens: 'nope' }] }])),
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((e) => e.includes(`${TOP}.fields[0].suggestions[0]`))).toBe(true);
  });
});

describe('completion inside objects', () => {
  it('expands the $tokens items of an inner string field and keeps the written form', () => {
    const s = parsed(
      spec(wrap([{ key: 'markup', type: 'string', completion: COMPLETION }])),
    );
    const field = inner(s, 'obj', 'markup');
    expect(field.completion.rules[0].items).toEqual(['btn', 'div']);
    expect(field.completionSource).toEqual(COMPLETION);
  });

  it('expands in nested objects and in an object column', () => {
    const s = parsed(
      spec([
        ...wrap([
          {
            key: 'deeper',
            type: 'object',
            fields: [{ key: 'markup', type: 'string', completion: COMPLETION }],
          },
        ]),
        {
          key: 'rows',
          type: 'table',
          columns: [
            {
              key: 'cell',
              type: 'object',
              fields: [{ key: 'markup', type: 'string', completion: COMPLETION }],
            },
          ],
        },
      ]),
    );
    expect(inner(s, 'obj', 'deeper', 'markup').completion.rules[0].items).toEqual([
      'btn',
      'div',
    ]);
    expect(inner(s, 'rows', 'cell', 'markup').completion.rules[0].items).toEqual([
      'btn',
      'div',
    ]);
  });

  it('a completion on an inner field that is not a string is an error at its path', () => {
    const errors = errorsOf(
      spec(wrap([{ key: 'n', type: 'number', completion: COMPLETION }])),
    );
    expect(errors.some((e) => e.includes(`${TOP}.fields[0].completion`))).toBe(true);
  });

  it('a bad rule of an inner field is reported at the inner path', () => {
    const errors = errorsOf(
      spec(
        wrap([
          {
            key: 'markup',
            type: 'string',
            completion: { rules: [{ after: '(', items: ['a'] }] },
          },
        ]),
      ),
    );
    expect(errors.some((e) => e.includes(`${TOP}.fields[0].completion.rules[0]`))).toBe(
      true,
    );
  });
});
