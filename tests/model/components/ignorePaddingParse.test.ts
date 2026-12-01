// FB5 (decision 11 of #3131): `ignorePadding`, a literal list of sides a child takes out of its parent's padding.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import { validateComponent } from '../../../src/model/components/parseComponent';
import { checkSchema } from '../../support/jsonSchema';

const schema: Record<string, unknown> = JSON.parse(
  readFileSync(new URL('../../../docs/component.schema.json', import.meta.url), 'utf8'),
);

type Json = Record<string, unknown>;
const V4 = 'only allowed with formatVersion 4';

function file(template: Json, formatVersion = 4): Json {
  return {
    format: COMPONENT_FORMAT,
    formatVersion,
    id: 'c',
    name: 'C',
    size: { width: 320, height: 200 },
    template,
  };
}

const root = (children: Json[], extra: Json = {}): Json => ({
  type: 'frame',
  name: 'root',
  layout: { type: 'column', padding: 16 },
  children,
  ...extra,
});

const issues = (template: Json, version = 4): string[] =>
  validateComponent(file(template, version));

const child = (ignorePadding: unknown): Json => ({
  type: 'rect',
  width: 'fill',
  height: 40,
  ignorePadding,
});

describe('ignorePadding parse', () => {
  it('accepts a non-empty list of distinct sides on a child', () => {
    expect(issues(root([child(['start', 'end', 'top'])]))).toEqual([]);
    expect(issues(root([child(['bottom'])]))).toEqual([]);
  });

  it('accepts the key on a frame, a repeat and the root of a repeat template', () => {
    const frame = { type: 'frame', ignorePadding: ['top'], children: [] };
    expect(issues(root([frame]))).toEqual([]);
    const repeat = {
      type: 'repeat',
      count: 2,
      ignorePadding: ['start'],
      layout: { type: 'column', padding: 8 },
      template: { type: 'frame', ignorePadding: ['start', 'end'], children: [] },
    };
    expect(issues(root([repeat]))).toEqual([]);
  });

  it('matches the JSON Schema on valid and invalid lists', () => {
    expect(checkSchema(schema, file(root([child(['start', 'top'])])))).toEqual([]);
    expect(checkSchema(schema, file(root([child([])]))).length).toBeGreaterThan(0);
    expect(checkSchema(schema, file(root([child(['middle'])]))).length).toBeGreaterThan(
      0,
    );
    expect(
      checkSchema(schema, file(root([child(['top', 'top'])]))).length,
    ).toBeGreaterThan(0);
  });

  it('rejects an empty list', () => {
    expect(issues(root([child([])]))).toEqual([
      'template.children[0].ignorePadding: expected a non-empty list of sides',
    ]);
  });

  it('rejects a value that is not a list', () => {
    expect(issues(root([child('top')]))).toEqual([
      'template.children[0].ignorePadding: expected a non-empty list of sides',
    ]);
  });

  it('rejects an unknown side at the item path', () => {
    expect(issues(root([child(['start', 'left'])]))).toEqual([
      'template.children[0].ignorePadding: expected one of: start, end, top, bottom',
    ]);
  });

  it('rejects a repeated side', () => {
    expect(issues(root([child(['top', 'start', 'top'])]))).toEqual([
      'template.children[0].ignorePadding: repeated side: top',
    ]);
  });

  it('rejects an expression', () => {
    expect(issues(root([child({ $if: [true, ['top'], ['end']] })]))).toEqual([
      'template.children[0].ignorePadding: expected a non-empty list of sides',
    ]);
  });

  it('rejects the key on the template root', () => {
    expect(issues(root([], { ignorePadding: ['top'] }))).toEqual([
      'template.ignorePadding: not valid on the root',
    ]);
  });

  it('rejects the key before formatVersion 4', () => {
    expect(issues(root([child(['top'])]), 3)).toEqual([
      `template.children[0].ignorePadding: ${V4}`,
    ]);
  });
});
