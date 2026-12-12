// `formatVersion` 36 (stage #4150, RN3; decisions 7 and 14): `arrows` on the annotation type, the look of
// every arrow that leaves or reaches a marking of the type: `{ line?: "solid" | "dashed", end?: "arrow" | "dot" |
// "none" }` with at least one key. Valid from 36; before it `only allowed with formatVersion 36`; an error on an
// arrow-only type; outside the version contract (drawing only).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ARROWS_VERSION,
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  parseSpec,
  serializeSpec,
} from '../../src/model';
import { diffSpecs } from '../../src/model/specVersions';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const jsonSchema = JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as Record<
  string,
  unknown
>;
const jsonValidator = z.fromJSONSchema(jsonSchema as never);

const TYPE = 'layers[0].annotationTypes[0]';
const V = ARROWS_VERSION;

/** A specialization with one type, `note`, edited by `edit`. */
function spec(formatVersion: number, type: Json = {}): Json {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 'arrows',
    name: 'Arrows',
    version: 1,
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [{ id: 'note', name: 'Note', fields: [], ...type }],
      },
    ],
  };
}

const issuesOf = (value: Json) => {
  const result = parseSpec(value);
  return result.ok ? [] : result.issues;
};

describe('formatVersion 36: arrows on the type', () => {
  it('36 is the version of `arrows` and is in the list (40, of the arrow looks, is no longer the current one)', () => {
    expect(ARROWS_VERSION).toBe(36);
    expect(SPEC_FORMAT_VERSION).toBe(41);
    expect(SPEC_FORMAT_VERSIONS).toContain(36);
  });

  it('a valid look is kept in the parsed type and serialized', () => {
    const result = parseSpec(spec(V, { arrows: { line: 'dashed', end: 'dot' } }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.layers[0]?.annotationTypes[0]).toMatchObject({
      id: 'note',
      arrows: { line: 'dashed', end: 'dot' },
    });
    expect(serializeSpec(result.spec)).toContain('"dashed"');
  });

  it('one key alone is valid, with each allowed value', () => {
    for (const line of ['solid', 'dashed']) {
      expect(issuesOf(spec(V, { arrows: { line } })), line).toEqual([]);
    }
    for (const end of ['arrow', 'dot', 'none']) {
      expect(issuesOf(spec(V, { arrows: { end } })), end).toEqual([]);
    }
  });

  it('an empty object is refused at the key', () => {
    expect(issuesOf(spec(V, { arrows: {} }))).toContainEqual(
      expect.objectContaining({ path: `${TYPE}.arrows` }),
    );
  });

  it('a value that is not an object is refused at the key', () => {
    for (const value of ['dashed', 1, null, [], true]) {
      expect(
        issuesOf(spec(V, { arrows: value })).some(
          (issue) => issue.path === `${TYPE}.arrows`,
        ),
        JSON.stringify(value),
      ).toBe(true);
    }
  });

  it('an unknown key is refused at its path', () => {
    expect(issuesOf(spec(V, { arrows: { line: 'dashed', zz: 'red' } }))).toContainEqual(
      expect.objectContaining({ path: `${TYPE}.arrows.zz` }),
    );
  });

  it('an unknown value is refused at its path', () => {
    expect(issuesOf(spec(V, { arrows: { line: 'dotted' } }))).toContainEqual(
      expect.objectContaining({ path: `${TYPE}.arrows.line` }),
    );
    expect(issuesOf(spec(V, { arrows: { end: 'square' } }))).toContainEqual(
      expect.objectContaining({ path: `${TYPE}.arrows.end` }),
    );
    expect(issuesOf(spec(V, { arrows: { line: 3 } }))).toContainEqual(
      expect.objectContaining({ path: `${TYPE}.arrows.line` }),
    );
  });

  it('on an arrow-only type it is valid from the delivery version and an error below it', () => {
    expect(
      issuesOf(spec(40, { appliesTo: ['arrow'], arrows: { line: 'dashed' } })),
    ).toEqual([]);
    expect(
      issuesOf(spec(V, { appliesTo: ['arrow'], arrows: { line: 'dashed' } })),
    ).toContainEqual(
      expect.objectContaining({
        path: `${TYPE}.arrows`,
        message: 'only allowed with formatVersion 40',
      }),
    );
  });

  it('on a type that applies to marking and arrow it is valid', () => {
    expect(
      issuesOf(spec(V, { appliesTo: ['marking', 'arrow'], arrows: { end: 'none' } })),
    ).toEqual([]);
  });

  it('in the version before it the key is refused at its exact path, with the version in the text', () => {
    expect(issuesOf(spec(V - 1, { arrows: { line: 'dashed' } }))).toContainEqual(
      expect.objectContaining({
        path: `${TYPE}.arrows`,
        message: `only allowed with formatVersion ${V}`,
      }),
    );
  });

  it('in an old version (7) and with an empty object it is refused as well', () => {
    expect(issuesOf(spec(7, { arrows: { end: 'dot' } }))).toContainEqual(
      expect.objectContaining({
        path: `${TYPE}.arrows`,
        message: `only allowed with formatVersion ${V}`,
      }),
    );
    expect(issuesOf(spec(V - 1, { arrows: {} }))).toContainEqual(
      expect.objectContaining({
        path: `${TYPE}.arrows`,
        message: `only allowed with formatVersion ${V}`,
      }),
    );
  });

  it('without the key, the current and the earlier version are valid as before', () => {
    expect(issuesOf(spec(V))).toEqual([]);
    expect(issuesOf(spec(V - 1))).toEqual([]);
  });

  it('the JSON Schema mirrors the zod: a look passes, an unknown value does not', () => {
    expect(
      jsonValidator.safeParse(spec(V, { arrows: { line: 'dashed', end: 'dot' } }))
        .success,
    ).toBe(true);
    expect(jsonValidator.safeParse(spec(V, { arrows: { line: 'dotted' } })).success).toBe(
      false,
    );
    expect(jsonValidator.safeParse(spec(V, { arrows: { color: 'red' } })).success).toBe(
      false,
    );
  });

  it('adding, changing or removing arrows is outside the version contract (no difference)', () => {
    const plain = parseSpec(spec(V));
    const marked = parseSpec(spec(V, { arrows: { line: 'dashed', end: 'dot' } }));
    const other = parseSpec(spec(V, { arrows: { end: 'none' } }));
    expect(plain.ok && marked.ok && other.ok).toBe(true);
    if (!plain.ok || !marked.ok || !other.ok) return;
    expect(diffSpecs(plain.spec, marked.spec)).toEqual([]);
    expect(diffSpecs(marked.spec, plain.spec)).toEqual([]);
    expect(diffSpecs(marked.spec, other.spec)).toEqual([]);
  });
});
