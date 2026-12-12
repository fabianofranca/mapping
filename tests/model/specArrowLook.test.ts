// The delivery's `formatVersion` (`ARROW_LOOKS_VERSION`, #4300, A1): `arrows` on a type that applies to arrows, with
// `start`, the new markers, `color` and `variants`. Each new key and value is `only allowed with formatVersion <N>`
// at its exact path below <N>.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ARROW_LOOKS_VERSION,
  ARROW_MARKERS,
  SPEC_FORMAT_VERSIONS,
  parseSpec,
} from '../../src/model';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const jsonValidator = z.fromJSONSchema(
  JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as never,
);

const N = ARROW_LOOKS_VERSION;
const AT = 'layers[0].annotationTypes[0].arrows';

function spec(formatVersion: number, arrows: unknown, type: Json = {}): Json {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 'rel',
    name: 'Rel',
    version: 1,
    tokens: {
      modes: ['light', 'dark'],
      values: { muted: { light: '#64748B', dark: '#94A3B8' }, gap: 4, face: 'Inter' },
    },
    layers: [
      {
        id: 'ui',
        name: 'UI',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'relation',
            name: 'Relation',
            appliesTo: ['arrow'],
            fields: [
              { key: 'kind', label: 'Kind', type: 'enum', options: ['a', 'b'] },
              { key: 'note', label: 'Note', type: 'string' },
            ],
            arrows,
            ...type,
          },
        ],
      },
    ],
  };
}

const issues = (value: Json) => {
  const r = parseSpec(value);
  return r.ok ? [] : r.issues;
};
const paths = (value: Json) => issues(value).map((i) => i.path);

describe('arrow looks (formatVersion of the delivery)', () => {
  it('is 40 and the markers are the seven of the plan', () => {
    expect(ARROW_LOOKS_VERSION).toBe(40);
    expect(SPEC_FORMAT_VERSIONS).toContain(ARROW_LOOKS_VERSION);
    expect(ARROW_MARKERS).toEqual([
      'none',
      'arrow',
      'open-arrow',
      'hollow-triangle',
      'diamond',
      'hollow-diamond',
      'dot',
    ]);
  });

  it('a full look is valid on an arrow-only and on a marking+arrow type', () => {
    const look = {
      line: 'dashed',
      start: 'diamond',
      end: 'open-arrow',
      color: { $token: 'muted' },
      variants: {
        field: 'kind',
        cases: { a: { end: 'hollow-triangle', color: '#112233' }, b: { start: 'dot' } },
      },
    };
    expect(issues(spec(N, look))).toEqual([]);
    expect(issues(spec(N, look, { appliesTo: ['marking', 'arrow'] }))).toEqual([]);
  });

  it('is an error below N, at the exact paths', () => {
    expect(issues(spec(N - 1, { line: 'dashed' }))).toContainEqual(
      expect.objectContaining({
        path: AT,
        message: `only allowed with formatVersion ${N}`,
      }),
    );
    const mixed = { appliesTo: ['marking', 'arrow'] };
    expect(paths(spec(N - 1, { start: 'dot' }, mixed))).toContain(`${AT}.start`);
    expect(paths(spec(N - 1, { color: '#112233' }, mixed))).toContain(`${AT}.color`);
    expect(
      paths(
        spec(
          N - 1,
          { variants: { field: 'kind', cases: { a: { line: 'dashed' } } } },
          mixed,
        ),
      ),
    ).toContain(`${AT}.variants`);
    expect(paths(spec(N - 1, { end: 'diamond' }, mixed))).toContain(`${AT}.end`);
    expect(issues(spec(N - 1, { line: 'dashed', end: 'dot' }, mixed))).toEqual([]);
  });

  it('refuses an unknown marker, key and a bad color', () => {
    expect(paths(spec(N, { start: 'square' }))).toContain(`${AT}.start`);
    expect(paths(spec(N, { end: 'square' }))).toContain(`${AT}.end`);
    expect(issues(spec(N, { zz: 1 }))).toContainEqual(
      expect.objectContaining({ path: `${AT}.zz`, message: 'unknown key: zz' }),
    );
    expect(paths(spec(N, { color: 'red' }))).toContain(`${AT}.color`);
    expect(paths(spec(N, { color: '#12345' }))).toContain(`${AT}.color`);
    expect(paths(spec(N, { color: { $token: 'gap' } }))).toContain(`${AT}.color`);
    expect(paths(spec(N, { color: { $token: 'face' } }))).toContain(`${AT}.color`);
    expect(issues(spec(N, { color: { $token: 'nope' } }))).toContainEqual(
      expect.objectContaining({
        path: `${AT}.color`,
        message: 'the token "nope" does not exist in the specialization tokens',
      }),
    );
  });

  it('checks variants', () => {
    const v = (variants: unknown) => spec(N, { variants });
    expect(paths(v({ field: 'zz', cases: { a: { line: 'solid' } } }))).toContain(
      `${AT}.variants.field`,
    );
    expect(paths(v({ field: 'note', cases: { a: { line: 'solid' } } }))).toContain(
      `${AT}.variants.field`,
    );
    expect(paths(v({ field: 'kind', cases: { zz: { line: 'solid' } } }))).toContain(
      `${AT}.variants.cases.zz`,
    );
    expect(paths(v({ field: 'kind', cases: {} }))).toContain(`${AT}.variants.cases`);
    expect(issues(v({ field: 'kind', cases: { a: {} } }))).toContainEqual(
      expect.objectContaining({
        path: `${AT}.variants.cases.a`,
        message: 'empty case: declare line, start, end or color',
      }),
    );
    expect(paths(v({ field: 'kind', cases: { a: { variants: {} } } }))).toContain(
      `${AT}.variants.cases.a.variants`,
    );
    expect(paths(v({ field: 'kind', cases: { a: { end: 'square' } } }))).toContain(
      `${AT}.variants.cases.a.end`,
    );
    expect(paths(v({ field: 'kind', cases: { a: { line: 'solid' } }, zz: 1 }))).toContain(
      `${AT}.variants.zz`,
    );
  });

  it('the JSON Schema accepts a full look and refuses an unknown marker', () => {
    const ok = spec(N, { start: 'diamond', color: { $token: 'muted' } });
    expect(jsonValidator.safeParse(ok).success).toBe(true);
    expect(jsonValidator.safeParse(spec(N, { start: 'square' })).success).toBe(false);
  });
});
