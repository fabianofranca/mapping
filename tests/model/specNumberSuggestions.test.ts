// `suggestions` on numbers (`SPEC_NUMBER_SUGGESTIONS_FORMAT_VERSION`, stage #5789, B1; decision 31): on a
// `number` field, a `number` column at any level and a `number` inner field of an object.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  parseSpec,
  SPEC_FORMAT_VERSION,
  SPEC_NUMBER_SUGGESTIONS_FORMAT_VERSION,
} from '../../src/model/spec';
import { writtenSpec } from '../../src/model/serialization';
import { diffSpecs } from '../../src/model/specVersions';
import { checkSimpleValue } from '../../src/model/fieldValues';

type Json = Record<string, unknown>;

const V = SPEC_NUMBER_SUGGESTIONS_FORMAT_VERSION;
const BELOW = `only allowed with formatVersion ${V}`;
const FIELD = 'layers[0].annotationTypes[0].fields[0]';

const jsonValidator = z.fromJSONSchema(
  JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as never,
);

function spec(field: Json, formatVersion: number = V, version = 1): Json {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 's',
    name: 'S',
    version,
    tokens: { values: { a: { $value: 'x', $group: 'sizes' } } },
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [{ id: 't', name: 'T', fields: [field] }],
      },
    ],
  };
}

const num = (suggestions: unknown, extra: Json = {}): Json => ({
  key: 'size',
  type: 'number',
  suggestions,
  ...extra,
});

const table = (columns: Json[]): Json => ({ key: 'tb', type: 'table', columns });

/** The field, then where its `suggestions` sit: a column, a nested column and an inner field. */
const PLACES: [string, (member: Json) => Json, string][] = [
  ['a field', (m) => m, FIELD],
  ['a table column', (m) => table([m]), `${FIELD}.columns[0]`],
  [
    'a nested table column',
    (m) => table([{ key: 'in', type: 'table', columns: [m] }]),
    `${FIELD}.columns[0].columns[0]`,
  ],
  [
    'an inner field of an object',
    (m) => ({ key: 'ob', type: 'object', fields: [m] }),
    `${FIELD}.fields[0]`,
  ],
];

function issuesOf(input: unknown): { path: string; message: string }[] {
  const result = parseSpec(input);
  return result.ok ? [] : result.issues.map(({ path, message }) => ({ path, message }));
}

describe('suggestions on numbers', () => {
  it('the version of the raise is the current one', () => {
    expect(SPEC_NUMBER_SUGGESTIONS_FORMAT_VERSION).toBe(SPEC_FORMAT_VERSION);
  });

  it.each(PLACES)('is valid on %s, in the order written', (_, wrap, path) => {
    const input = spec(wrap(num([16, 12, -1.5, 0])));
    expect(issuesOf(input)).toEqual([]);
    expect(jsonValidator.safeParse(input).success).toBe(true);
    const result = parseSpec(input);
    if (!result.ok) throw new Error(path);
    expect(JSON.stringify(writtenSpec(result.spec))).toContain('[16,12,-1.5,0]');
  });

  it.each(PLACES)('below the version is an error at the key on %s', (_, wrap, path) => {
    expect(issuesOf(spec(wrap(num([1])), V - 1))).toEqual([
      { path: `${path}.suggestions`, message: BELOW },
    ]);
  });

  it.each<[string, unknown[], number]>([
    ['a text', [1, '2'], 1],
    ['a non-finite number', [1, Infinity], 1],
    ['NaN', [NaN], 0],
    ['a repeated number', [1, 2, 1], 2],
    ['a $tokens item', [1, { $tokens: 'sizes' }], 1],
  ])('refuses %s at the item', (_, list, at) => {
    for (const [, wrap, path] of PLACES) {
      expect(issuesOf(spec(wrap(num(list))))).toContainEqual(
        expect.objectContaining({ path: `${path}.suggestions[${at}]` }),
      );
    }
  });

  it('refuses an empty list and more than 200', () => {
    expect(issuesOf(spec(num([])))).toContainEqual({
      path: `${FIELD}.suggestions`,
      message: 'cannot be empty; remove the key or list at least one suggestion',
    });
    const many = Array.from({ length: 201 }, (_, i) => i);
    expect(issuesOf(spec(num(many)))).toContainEqual({
      path: `${FIELD}.suggestions`,
      message: 'at most 200 suggestions',
    });
    expect(issuesOf(spec(num(many.slice(1))))).toEqual([]);
  });

  it('a number in a text list is still an error', () => {
    const input = spec({ key: 'k', type: 'string', suggestions: ['a', 2] });
    expect(issuesOf(input)).toContainEqual(
      expect.objectContaining({ path: `${FIELD}.suggestions[1]` }),
    );
  });

  it.each<Json>([
    { key: 'd', type: 'date' },
    { key: 'e', type: 'enum', options: ['a'] },
    { key: 'c', type: 'color' },
    { key: 'i', type: 'icon' },
  ])('on a $type it is still refused', (base) => {
    for (const [, wrap, path] of PLACES) {
      expect(issuesOf(spec(wrap({ ...base, suggestions: [1] })))).toContainEqual({
        path: `${path}.suggestions`,
        message: 'only allowed in a string or number field or column',
      });
    }
  });

  it('never restricts the value', () => {
    expect(checkSimpleValue({ key: 'k', type: 'number' }, 99)).toBeNull();
    expect(issuesOf(spec(num([1], { default: 99 })))).toEqual([]);
  });

  it('a change of the list is not a version break', () => {
    const load = (list: number[] | undefined, version: number) => {
      const result = parseSpec(spec(num(list), V, version));
      if (!result.ok) throw new Error(JSON.stringify(result.issues));
      return result.spec;
    };
    expect(diffSpecs(load([1, 2], 1), load([3], 2))).toEqual([]);
    expect(diffSpecs(load([1], 1), load(undefined, 2))).toEqual([]);
  });
});
