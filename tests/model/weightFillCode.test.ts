import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  parseSpec,
  renderChildLayoutCode,
  SPEC_FORMAT_VERSIONS,
  SPEC_WEIGHT_FILL_FORMAT_VERSION,
  type SpecPlatformLayout,
} from '../../src/model';

// `{weightFill}` in `platforms[].layout` (stage #5622, WF4, decision 16): the Compose example of docs/SPEC-FORMAT.md
// validates and writes `Modifier.weight(1f, fill = false)` for a `row` child with `weight: 1, weightFill: false` and
// `Modifier.weight(2f)` for `weight: 2` alone; a `weightFill` entry key and a `values` key other than "true"/"false"
// are errors at their path; below the version the placeholder is `only allowed with formatVersion <n>`.

const V = SPEC_WEIGHT_FILL_FORMAT_VERSION;
const jsonValidator = z.fromJSONSchema(
  JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as never,
);

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const FILL = { weightFill: { true: '', false: ', fill = false' } };
/** The example of decision 16 (the one `docs/SPEC-FORMAT.md` shows). */
const COMPOSE: SpecPlatformLayout = {
  row: { weight: 'Modifier.weight({weight}f{weightFill})' },
  column: { weight: 'Modifier.weight({weight}f{weightFill})' },
  values: { row: FILL, column: FILL },
};

const file = (formatVersion: number, layout: unknown = COMPOSE): Json => ({
  format: 'mapping-spec',
  formatVersion,
  id: 'lib',
  name: 'Lib',
  version: 1,
  platforms: [{ id: 'compose', name: 'Compose', language: 'kotlin', layout }],
  layers: [
    {
      id: 'c',
      name: 'Components',
      color: '#1E88E5',
      annotationTypes: [{ id: 'box', name: 'Box', fields: [] }],
    },
  ],
});

const issues = (spec: Json): { path: string; message: string }[] => {
  const result = parseSpec(spec);
  return result.ok ? [] : result.issues.map(({ path, message }) => ({ path, message }));
};

describe('{weightFill}: validation', () => {
  it('the version is listed and the Compose example validates, in the schema too', () => {
    expect(SPEC_FORMAT_VERSIONS).toContain(V);
    expect(issues(file(V))).toEqual([]);
    expect(jsonValidator.safeParse(file(V)).success).toBe(true);
  });

  it('below the version the placeholder and its values are only allowed with formatVersion <n>', () => {
    const found = issues(file(V - 1));
    const only = `only allowed with formatVersion ${V}`;
    expect(found).toContainEqual({
      path: 'platforms[0].layout.row.weight',
      message: only,
    });
    expect(found).toContainEqual({
      path: 'platforms[0].layout.values.row.weightFill',
      message: only,
    });
  });

  it('weightFill as a layout entry key is the unknown-key error', () => {
    const found = issues(file(V, { row: { weightFill: 'x' } })).map((i) => i.path);
    expect(found).toContain('platforms[0].layout.row.weightFill');
  });

  it('a values key other than "true" or "false" is an error at its path', () => {
    const found = issues(
      file(V, { values: { row: { weightFill: { true: '', maybe: 'x' } } } }),
    ).map((i) => i.path);
    expect(found).toEqual(['platforms[0].layout.values.row.weightFill.maybe']);
  });
});

describe('{weightFill}: the code of a child', () => {
  it('weight 1 with weightFill false gives Modifier.weight(1f, fill = false)', () => {
    expect(
      renderChildLayoutCode(COMPOSE, 'row', { weight: 1, weightFill: false }),
    ).toEqual(['Modifier.weight(1f, fill = false)']);
  });

  it('weight 2 alone gives Modifier.weight(2f)', () => {
    expect(renderChildLayoutCode(COMPOSE, 'row', { weight: 2 })).toEqual([
      'Modifier.weight(2f)',
    ]);
    expect(
      renderChildLayoutCode(COMPOSE, 'column', { weight: 2, weightFill: true }),
    ).toEqual(['Modifier.weight(2f)']);
  });

  it('without values the template writes true for a marking without the key', () => {
    const layout: SpecPlatformLayout = {
      row: { weight: 'Modifier.weight({weight}f, fill = {weightFill})' },
    };
    expect(renderChildLayoutCode(layout, 'row', { weight: 3 })).toEqual([
      'Modifier.weight(3f, fill = true)',
    ]);
    expect(
      renderChildLayoutCode(layout, 'row', { weight: 3, weightFill: false }),
    ).toEqual(['Modifier.weight(3f, fill = false)']);
  });

  it('a missing translation passes the value as it is; an empty one writes nothing', () => {
    const layout: SpecPlatformLayout = {
      row: { weight: 'w({weight}){weightFill}' },
      values: { row: { weightFill: { true: '' } } },
    };
    expect(renderChildLayoutCode(layout, 'row', { weight: 1 })).toEqual(['w(1)']);
    expect(
      renderChildLayoutCode(layout, 'row', { weight: 1, weightFill: false }),
    ).toEqual(['w(1)false']);
  });

  it('a weightFill without a weight writes no weight line', () => {
    expect(renderChildLayoutCode(COMPOSE, 'row', { weightFill: false })).toEqual([]);
  });
});
