import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  parseSpec,
  renderChildLayoutCode,
  SPEC_CHILD_LAYOUT_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  type SpecPlatformLayout,
} from '../../src/model';

// `platforms[].layout` (stage #5491, A6, decision 24): the Compose example of docs/SPEC-FORMAT.md validates and writes
// `Modifier.weight(2f)` for a `row` child with `weight: 2` and `Modifier.align(Alignment.Center)` for a `none` child
// with `align` and `justify` `center`; an unknown layout type, key or placeholder is an error at its path.

const V = SPEC_CHILD_LAYOUT_FORMAT_VERSION;
const jsonValidator = z.fromJSONSchema(
  JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as never,
);

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The example of decision 24 (the one `docs/SPEC-FORMAT.md` shows). */
const COMPOSE: SpecPlatformLayout = {
  row: {
    weight: 'Modifier.weight({weight}f)',
    align: 'Modifier.align(Alignment.{align})',
  },
  column: {
    weight: 'Modifier.weight({weight}f)',
    align: 'Modifier.align(Alignment.{align})',
  },
  none: { align: 'Modifier.align(Alignment.{place})' },
  grid: { span: 'GridItemSpan({span})' },
  values: {
    row: { align: { start: 'Top', center: 'CenterVertically', end: 'Bottom' } },
    column: { align: { start: 'Start', center: 'CenterHorizontally', end: 'End' } },
    none: {
      place: {
        'start-start': 'TopStart',
        'center-center': 'Center',
        'end-end': 'BottomEnd',
      },
    },
  },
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

describe('platforms[].layout: validation', () => {
  it('the version is listed and the example validates, in the schema too', () => {
    expect(SPEC_FORMAT_VERSIONS).toContain(V);
    expect(issues(file(V))).toEqual([]);
    expect(jsonValidator.safeParse(file(V)).success).toBe(true);
  });

  it('below the version it is only allowed with formatVersion <n>, at its path', () => {
    expect(issues(file(V - 1))).toContainEqual({
      path: 'platforms[0].layout',
      message: `only allowed with formatVersion ${V}`,
    });
  });

  it('an unknown layout type is an error at its path', () => {
    const found = issues(file(V, { flex: { weight: 'x' } })).map((i) => i.path);
    expect(found).toContain('platforms[0].layout.flex');
  });

  it('an unknown key is an error at its path', () => {
    const found = issues(file(V, { row: { gap: 'x' } })).map((i) => i.path);
    expect(found).toContain('platforms[0].layout.row.gap');
  });

  it('a placeholder outside the five is an error at the template', () => {
    const found = issues(file(V, { row: { weight: 'Modifier.weight({size}f)' } }));
    expect(found.map((i) => i.path)).toContain('platforms[0].layout.row.weight');
    expect(found[0]?.message).toContain('"size"');
  });

  it('an unknown layout type and placeholder in values are errors at their path', () => {
    const found = issues(
      file(V, { values: { flex: { align: { a: 'b' } }, row: { size: { a: 'b' } } } }),
    ).map((i) => i.path);
    expect(found).toContain('platforms[0].layout.values.flex');
    expect(found).toContain('platforms[0].layout.values.row.size');
  });
});

describe('platforms[].layout: the code of a child', () => {
  it('a `row` child with weight 2 gives Modifier.weight(2f)', () => {
    expect(renderChildLayoutCode(COMPOSE, 'row', { weight: 2 })).toEqual([
      'Modifier.weight(2f)',
    ]);
  });

  it('a `none` child with align and justify center gives Modifier.align(Alignment.Center)', () => {
    expect(
      renderChildLayoutCode(COMPOSE, 'none', { align: 'center', justify: 'center' }),
    ).toEqual(['Modifier.align(Alignment.Center)']);
  });

  it('translates align per layout type and keeps the keys in order', () => {
    expect(renderChildLayoutCode(COMPOSE, 'column', { align: 'end', weight: 1 })).toEqual(
      ['Modifier.weight(1f)', 'Modifier.align(Alignment.End)'],
    );
  });

  it('a template naming a key the child does not set writes nothing', () => {
    expect(renderChildLayoutCode(COMPOSE, 'none', { align: 'center' })).toEqual([]);
    expect(renderChildLayoutCode(COMPOSE, 'row', {})).toEqual([]);
  });

  it('a missing translation passes the value as it is', () => {
    expect(renderChildLayoutCode(COMPOSE, 'row', { align: 'stretch' })).toEqual([
      'Modifier.align(Alignment.stretch)',
    ]);
    expect(renderChildLayoutCode(COMPOSE, 'grid', { span: 3 })).toEqual([
      'GridItemSpan(3)',
    ]);
  });

  it('no layout, or none for the parent type, writes nothing', () => {
    expect(renderChildLayoutCode(undefined, 'row', { weight: 1 })).toEqual([]);
    expect(renderChildLayoutCode({ row: {} }, 'grid', { span: 1 })).toEqual([]);
  });
});
