// Stage #4557, OB5 (decisions 23 and 24): a dotted `$field` walks an `object` field's value.
import { describe, expect, it } from 'vitest';
import type { Condition, Expr, FieldValues } from '../../../src/model/components/componentFormat';
import {
  evaluate,
  evaluateBoolean,
  evaluateCondition,
  evaluateText,
  referencedFields,
  referencedPaths,
} from '../../../src/model/components/expressions';

const values: FieldValues = {
  variant: { kind: 'photo', category: null, label: 'Ana', url: 'a.png', on: 'yes' },
  form: { formId: 'f1', nested: { deep: 'x' } },
  plain: 'text',
};

describe('dotted $field (decision 23)', () => {
  it('reads an inner field, at any depth', () => {
    expect(evaluateText({ $field: 'variant.label' }, values)).toBe('Ana');
    expect(evaluateText({ $field: 'form.nested.deep' }, values)).toBe('x');
  });

  it('an absent or empty part reads as absent: the default applies', () => {
    const expr: Expr<string> = { $field: 'variant.category', default: 'dflt' };
    expect(evaluate(expr, values, '')).toBe('dflt');
    expect(evaluate({ $field: 'variant.missing', default: 'd2' }, values, '')).toBe('d2');
    expect(evaluate({ $field: 'nothing.at.all', default: 'd3' }, values, '')).toBe('d3');
    expect(evaluate({ $field: 'plain.sub', default: 'd4' }, values, '')).toBe('d4');
  });

  it('$switch, $has, $eq and the boolean $field read the path', () => {
    expect(
      evaluate(
        { $switch: 'variant.kind', cases: { photo: 'P', icon: 'I' }, default: 'D' },
        values,
        '',
      ),
    ).toBe('P');
    expect(evaluateCondition({ $has: 'variant.url' } as Condition, values)).toBe(true);
    expect(evaluateCondition({ $has: 'variant.category' } as Condition, values)).toBe(false);
    expect(evaluateCondition({ $eq: ['variant.kind', 'photo'] }, values)).toBe(true);
    expect(evaluateBoolean({ $field: 'variant.on' }, values, false)).toBe(true);
    expect(evaluateBoolean({ $field: 'variant.nope', default: true }, values, false)).toBe(true);
  });

  it('a key written with no dot reads exactly as before', () => {
    expect(evaluateText({ $field: 'plain' }, values)).toBe('text');
  });

  it('referencedFields names the field a path starts at, referencedPaths the whole path', () => {
    const expr = { a: { $field: 'variant.label' }, b: { $has: 'form.nested.deep' } };
    expect([...referencedFields(expr)]).toEqual(['variant', 'form']);
    expect([...referencedPaths(expr)]).toEqual(['variant.label', 'form.nested.deep']);
  });
});
