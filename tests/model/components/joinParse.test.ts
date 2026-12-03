// Format 4, stage #3436 (CL5): the `$join` expression (the rows of a `table` field joined into one text). The parser
// accepts and refuses exactly as decision 13 says.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import {
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';

type Raw = Record<string, unknown>;

const V4 = 'only allowed with formatVersion 4';

function file(template: unknown, version = 4): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 200, height: 100 },
    template,
  };
}

const join = (extra: Raw = {}): Raw => ({
  $join: {
    field: 'rows',
    template: { $field: 'label' },
    ...extra,
  },
});

const pathNode = (d: unknown): Raw => ({
  type: 'path',
  d,
  viewBox: [10, 10],
  stroke: { color: '#000', width: 1 },
});

const root = (child: Raw): Raw => ({
  type: 'frame',
  layout: { type: 'none' },
  children: [child],
});

const errorsOf = (child: Raw, version = 4): string[] =>
  validateComponent(file(root(child), version));

const inPath = (expr: unknown, version = 4): string[] =>
  errorsOf(pathNode(expr), version);

const D = 'template.children[0].d';

describe('$join: what the parser accepts', () => {
  it('accepts `field` and `template` alone, in a path `d`', () => {
    expect(inPath(join())).toEqual([]);
    expect(parseComponent(file(root(pathNode(join())))).ok).toBe(true);
  });

  it('accepts `separator`', () => {
    expect(inPath(join({ separator: ' ' }))).toEqual([]);
    expect(inPath(join({ separator: '' }))).toEqual([]);
  });

  it('is valid wherever `$concat` is: a text, a `$concat` part, a text operation and a `clipPath.d`', () => {
    const text = { type: 'text', text: join() };
    expect(errorsOf(text)).toEqual([]);
    expect(errorsOf({ type: 'text', text: { $concat: ['M', join()] } })).toEqual([]);
    expect(errorsOf({ type: 'text', text: { $upper: join() } })).toEqual([]);
    const clipped = {
      type: 'frame',
      width: 10,
      height: 10,
      clipPath: { d: join(), viewBox: [10, 10] },
      children: [],
    };
    expect(errorsOf(clipped)).toEqual([]);
  });

  it('accepts `$index`, columns and math in the `template`', () => {
    const template = {
      $concat: [
        {
          $if: { $lt: [{ $field: '$index' }, 1] },
          then: 'M',
          else: 'L',
        },
        { $mul: [{ $field: 'x' }, { $field: 'scale' }] },
        ' ',
        { $field: 'y' },
      ],
    };
    expect(inPath(join({ template }))).toEqual([]);
  });

  it('accepts a polyline in the same template', () => {
    const both = {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        { type: 'polyline', field: 'rows', y: { $field: 'v' } },
        pathNode(join()),
      ],
    };
    expect(validateComponent(file(both))).toEqual([]);
  });
});

describe('$join: what the parser refuses', () => {
  it('requires `field` and `template`', () => {
    expect(inPath({ $join: { template: 'a' } })).toEqual([
      `${D}.$join.field: required field`,
    ]);
    expect(inPath({ $join: { field: 'rows' } })).toEqual([
      `${D}.$join.template: required field`,
    ]);
    expect(inPath({ $join: {} })).toEqual([
      `${D}.$join.field: required field`,
      `${D}.$join.template: required field`,
    ]);
  });

  it('wants a literal text in `field` and in `separator`', () => {
    const key = 'expected a field key (non-empty text)';
    expect(inPath(join({ field: 5 }))).toEqual([`${D}.$join.field: ${key}`]);
    expect(inPath(join({ field: '' }))).toEqual([`${D}.$join.field: ${key}`]);
    expect(inPath(join({ field: { $field: 'which' } }))).toEqual([
      `${D}.$join.field: ${key}`,
    ]);
    expect(inPath(join({ separator: 5 }))).toEqual([
      `${D}.$join.separator: expected text`,
    ]);
    expect(inPath(join({ separator: { $field: 'sep' } }))).toEqual([
      `${D}.$join.separator: expected text`,
    ]);
  });

  it('wants an object', () => {
    expect(inPath({ $join: 'rows' })).toEqual([`${D}.$join: expected an object`]);
    expect(inPath({ $join: [] })).toEqual([`${D}.$join: expected an object`]);
  });

  it('refuses another key, inside and next to the operator', () => {
    expect(inPath(join({ gap: 2 }))).toEqual([`${D}.$join.gap: unknown key: gap`]);
    expect(inPath({ ...join(), default: 'M 0 0' })).toEqual([
      `${D}.default: unknown key: default`,
    ]);
  });

  it('refuses a `$join` inside another `$join`: `$join cannot be nested`', () => {
    const nested = join({ template: join() });
    expect(inPath(nested)).toEqual([`${D}.$join.template.$join: $join cannot be nested`]);
    const deep = join({ template: { $concat: ['a', join()] } });
    expect(inPath(deep)).toEqual([
      `${D}.$join.template.$concat[1].$join: $join cannot be nested`,
    ]);
  });

  it('refuses `$join` inside a repeat, at the key', () => {
    const repeat = {
      type: 'repeat',
      field: 'rows',
      template: {
        type: 'frame',
        layout: { type: 'none' },
        children: [{ type: 'text', text: join() }],
      },
    };
    expect(errorsOf(repeat)).toEqual([
      'template.children[0].template.children[0].text.$join: $join is not allowed inside a repeat',
    ]);
  });

  it('refuses `$join` inside the `template` of a runs table item', () => {
    const runs = {
      type: 'text',
      runs: [{ field: 'rows', template: { text: join() } }],
    };
    expect(errorsOf(runs)).toEqual([
      'template.children[0].runs[0].template.text.$join: $join is not allowed inside a repeat',
    ]);
  });

  it('refuses a `$join` in the `src` of an image', () => {
    const image = { type: 'image', src: join() };
    expect(errorsOf(image)).toEqual([
      'template.children[0].src: src only accepts literal text or { "$field": "<field>" }',
    ]);
  });

  it('is only allowed with formatVersion 4, at the key', () => {
    for (const version of [1, 2, 3])
      expect(inPath(join(), version)).toContain(`${D}.$join: ${V4}`);
    expect(inPath(join(), 3)).not.toContain(`${D}.$join.field: ${V4}`);
  });
});

describe('$join: the row scope', () => {
  it('accepts `$index` inside the `template`, and refuses it outside', () => {
    const inside = { $if: { $lt: [{ $field: '$index' }, 1] }, then: 'M', else: 'L' };
    expect(inPath(join({ template: inside }))).toEqual([]);
    expect(inPath({ $concat: [join(), { $field: '$index' }] })).toEqual([
      `${D}.$concat[1].$field: $index is only valid inside a repeat`,
    ]);
  });

  it('does not leak the row scope to the `separator` or to the next node', () => {
    const next = {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        pathNode(join({ template: { $field: '$index' } })),
        { type: 'text', text: { $field: '$index' } },
      ],
    };
    expect(validateComponent(file(next))).toEqual([
      'template.children[1].text.$field: $index is only valid inside a repeat',
    ]);
  });
});
