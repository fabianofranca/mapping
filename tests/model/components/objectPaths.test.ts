// Stage #4557, OB5 (decisions 23 and 24): a dotted `$field` walks an `object` field's value.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { parseComponent } from '../../../src/model/components/parseComponent';
import type { FrameNode, SceneNode } from '../../../src/model/components/scene';
import type {
  Condition,
  Expr,
  FieldValues,
} from '../../../src/model/components/componentFormat';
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
    expect(evaluateCondition({ $has: 'variant.category' } as Condition, values)).toBe(
      false,
    );
    expect(evaluateCondition({ $eq: ['variant.kind', 'photo'] }, values)).toBe(true);
    expect(evaluateBoolean({ $field: 'variant.on' }, values, false)).toBe(true);
    expect(
      evaluateBoolean({ $field: 'variant.nope', default: true }, values, false),
    ).toBe(true);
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

// The engine: a `repeat` over a table inside an object, and a row column that is itself an object.
type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const text = (field: string): Raw => ({
  type: 'text',
  text: { $field: field, default: '-' },
  font: { size: 10, lineHeight: 12 },
});

const row = (child: Raw): Raw => ({
  type: 'frame',
  layout: { type: 'row' },
  children: [child],
});

function drawn(template: Raw, fields: FieldValues): string[] {
  const parsed = parseComponent({
    format: 'mapping-component',
    formatVersion: 4,
    id: 'obj',
    name: 'Obj',
    size: { width: 200, height: 100 },
    template: { type: 'frame', layout: { type: 'column', gap: 2 }, children: [template] },
  });
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const { root } = instantiate(
    parsed.component,
    fields,
    { x: 0, y: 0, width: 200, height: 100 },
    { measure: approximateMeasurer },
  );
  const out: string[] = [];
  const visit = (node: SceneNode): void => {
    if (node.type === 'text') out.push(node.text);
    if (node.type === 'frame') node.children.forEach(visit);
  };
  visit(root as FrameNode);
  return out;
}

describe('the engine reads objects (decision 23)', () => {
  it('a repeat over a table inside an object draws its rows', () => {
    const repeat = {
      type: 'repeat',
      field: 'filters.chips',
      template: row(text('label')),
    };
    expect(
      drawn(repeat, {
        filters: { mode: 'all', chips: [{ label: 'A' }, { label: 'B' }] },
      }),
    ).toEqual(['A', 'B']);
    expect(drawn(repeat, { filters: null })).toEqual([]);
  });

  it('inside a repeat a row column that is an object is read as price.amount, and shadows a top-level field', () => {
    const repeat = {
      type: 'repeat',
      field: 'items',
      template: row(text('price.amount')),
    };
    expect(
      drawn(repeat, {
        items: [{ price: { amount: '3' } }, { price: { amount: null } }],
        price: { amount: 'top' },
      }),
    ).toEqual(['3', '-']);
  });

  it('outside the repeat the top-level object is read', () => {
    expect(drawn(text('price.amount'), { price: { amount: 'top' } })).toEqual(['top']);
  });
});
