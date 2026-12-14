// Format 4, stage #5128 (C1): the `$sum` expression (the sum of an expression over the rows of a `table` field). The
// parser accepts and refuses exactly as decision 25 says.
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

const sum = (extra: Raw = {}, field: unknown = 'slices'): Raw => ({
  $sum: { field, template: { $field: 'value' }, ...extra },
});

const root = (child: Raw): Raw => ({
  type: 'frame',
  layout: { type: 'none' },
  children: [child],
});

const errorsOf = (child: Raw, version = 4): string[] =>
  validateComponent(file(root(child), version));

/** A `$sum` as the `width` of a rectangle frame (a number position). */
const inWidth = (expr: unknown, version = 4): string[] =>
  errorsOf({ type: 'frame', width: expr, height: 10, children: [] }, version);

/** The `$sum` as the `sweepAngle` of an ellipse inside a `repeat` over `field`. */
const inRepeat = (expr: unknown, field = 'slices'): string[] =>
  errorsOf({
    type: 'repeat',
    field,
    template: ring(expr),
  });

const AT = 'template.children[0].width';

/** A row of a `repeat` (a frame) holding an ellipse whose `sweepAngle` is `expr`. */
const ring = (expr: unknown): Raw => ({
  type: 'frame',
  children: [{ type: 'ellipse', width: 10, height: 10, sweepAngle: expr }],
});

describe('$sum: what the parser accepts', () => {
  it('accepts `field` and `template` alone, in a number position', () => {
    expect(inWidth(sum())).toEqual([]);
    const ok = parseComponent(
      file(root({ type: 'frame', width: sum(), height: 10, children: [] })),
    );
    expect(ok.ok).toBe(true);
  });

  it('accepts the three ranges', () => {
    for (const range of ['all', 'before', 'through'])
      expect(inRepeat(sum({ range }))).toEqual([]);
    expect(inWidth(sum({ range: 'all' }))).toEqual([]);
  });

  it('accepts math, columns and `$index` in the `template`, and the sum as an operand', () => {
    const math = sum({ template: { $mul: [{ $field: 'value' }, 2] } });
    expect(inWidth({ $div: [math, 2] })).toEqual([]);
    expect(inWidth(sum({ template: { $field: '$index' } }))).toEqual([]);
  });
});

describe('$sum: what the parser refuses', () => {
  it('requires `field` and `template`', () => {
    expect(inWidth({ $sum: { template: { $field: 'value' } } })).toEqual([
      `${AT}.$sum.field: required field`,
    ]);
    expect(inWidth({ $sum: { field: 'slices' } })).toEqual([
      `${AT}.$sum.template: required field`,
    ]);
  });

  it('refuses a body that is not an object, an empty `field` and any other key', () => {
    expect(inWidth({ $sum: 'slices' })).toEqual([`${AT}.$sum: expected an object`]);
    expect(inWidth(sum({}, ''))).toEqual([
      `${AT}.$sum.field: expected a field key (non-empty text)`,
    ]);
    expect(inWidth(sum({ separator: ',' }))).toEqual([
      `${AT}.$sum.separator: unknown key: separator`,
    ]);
  });

  it('refuses a `range` that is not one of the three, at the `range` path', () => {
    const errors = inWidth(sum({ range: 'after' }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(`${AT}.$sum.range`);
    expect(inWidth(sum({ range: { $field: 'r' } }))[0]).toMatch(`${AT}.$sum.range`);
  });

  it('is only valid where a number is expected: not a color or a flag', () => {
    const msg = '$sum is only valid where a number is expected';
    expect(
      errorsOf({ type: 'frame', width: 5, height: 5, fill: sum(), children: [] }),
    ).toContain('template.children[0].fill: ' + msg);
    expect(errorsOf({ type: 'frame', visible: sum(), children: [] })[0]).toMatch(msg);
  });

  it('a running `range` in a `repeat` key other than its `template` is an error', () => {
    const errors = errorsOf({
      type: 'repeat',
      field: 'slices',
      gap: sum({ range: 'before' }),
      template: ring(1),
    });
    expect(errors).toEqual([
      'template.children[0].gap.$sum: range "before" needs a repeat over "slices"',
    ]);
  });

  it('refuses `before` and `through` outside a `repeat`, at the `$sum` path', () => {
    for (const range of ['before', 'through'])
      expect(inWidth(sum({ range }))).toEqual([
        `${AT}.$sum: range "${range}" needs a repeat over "slices"`,
      ]);
  });

  it('refuses `before` and `through` in a `repeat` over another field or by `count`', () => {
    const other = inRepeat(sum({ range: 'before' }), 'other');
    expect(other).toEqual([
      'template.children[0].template.children[0].sweepAngle.$sum: range "before" needs a repeat over "slices"',
    ]);
    const counted = errorsOf({
      type: 'repeat',
      count: 3,
      template: ring(sum({ range: 'through' })),
    });
    expect(counted).toHaveLength(1);
    expect(counted[0]).toMatch('needs a repeat over "slices"');
  });

  it('a `repeat` around an inner one over another field still counts: the outer table is the one named', () => {
    const nested = errorsOf({
      type: 'repeat',
      field: 'slices',
      template: {
        type: 'frame',
        children: [
          { type: 'repeat', field: 'marks', template: ring(sum({ range: 'before' })) },
        ],
      },
    });
    expect(nested).toEqual([]);
  });

  it('refuses a `$sum` inside a `$sum`, and inside a `$join`, at the inner path', () => {
    const inSum = inWidth(sum({ template: sum() }));
    expect(inSum).toEqual([`${AT}.$sum.template.$sum: $sum cannot be nested`]);
    const joined = errorsOf({
      type: 'text',
      text: { $join: { field: 'slices', template: sum({ template: 1 }) } },
    });
    expect(joined).toEqual([
      'template.children[0].text.$join.template.$sum: $sum cannot be nested',
    ]);
  });

  it('a `$sum` in a `repeat` template or beside a `$join` is not nested', () => {
    const beside = errorsOf({
      type: 'text',
      text: {
        $concat: [{ $join: { field: 'slices', template: { $field: 'value' } } }, sum()],
      },
    });
    expect(beside).toEqual([]);
  });

  it('is only allowed with formatVersion 4, at the key path', () => {
    expect(inWidth(sum(), 3)).toContain(`${AT}.$sum: ${V4}`);
    expect(inWidth(sum(), 2)).toContain(`${AT}.$sum: ${V4}`);
    expect(inWidth(sum(), 4)).toEqual([]);
  });
});
