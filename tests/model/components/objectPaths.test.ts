// Stage #4557, OB5 (decisions 23 and 24): a dotted `$field` walks an `object` field's value.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import {
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';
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
  isEmpty,
  truthy,
  referencedFields,
  referencedPaths,
} from '../../../src/model/components/expressions';
import { tableChain } from '../../../src/model/components/nesting';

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

describe('review findings (OB5)', () => {
  it('$rows and $join read a table inside an object by path', () => {
    const v: FieldValues = { filters: { chips: [{ n: 'a' }, { n: 'b' }] } };
    expect(evaluate({ $rows: 'filters.chips' } as Expr<number>, v, 0)).toBe(2);
    expect(
      evaluate(
        {
          $join: { field: 'filters.chips', template: { $field: 'n' }, separator: ',' },
        } as Expr<string>,
        v,
        '',
      ),
    ).toBe('a,b');
  });

  it('an object with every inner value empty is empty and falsy', () => {
    const empty: FieldValues = {
      variant: { label: null, url: '', nested: { deep: null }, chips: [] },
    };
    expect(isEmpty(empty.variant!)).toBe(true);
    expect(truthy(empty.variant!)).toBe(false);
    expect(evaluateCondition({ $has: 'variant' } as Condition, empty)).toBe(false);
    expect(evaluateBoolean({ $field: 'variant' }, empty, true)).toBe(false);
    const filled: FieldValues = { variant: { label: null, nested: { deep: 'x' } } };
    expect(isEmpty(filled.variant!)).toBe(false);
    expect(evaluateCondition({ $has: 'variant' } as Condition, filled)).toBe(true);
    expect(isEmpty([])).toBe(true);
  });

  it('a text fed an object draws no [object Object]', () => {
    expect(evaluateText({ $field: 'variant' }, values)).not.toContain('[object');
    expect(evaluateText({ $concat: ['a', { $field: 'variant' }] }, values)).not.toContain(
      '[object',
    );
  });

  it('a path never reads an inherited member', () => {
    for (const name of ['variant.constructor', 'variant.toString', 'variant.__proto__'])
      expect(evaluate({ $field: name, default: 'd' }, values, '')).toBe('d');
    expect(evaluate({ $field: 'constructor.name', default: 'd' }, values, '')).toBe('d');
  });

  it('a repeat over an items column that is not a table resolves the top-level table', () => {
    const fields = [
      {
        key: 'items',
        type: 'table',
        columns: [{ key: 'label', type: 'string' }],
      },
      { key: 'rows', type: 'table', columns: [{ key: 'items', type: 'string' }] },
    ];
    const out = tableChain(fields as never, ['rows', 'items']);
    expect(out[1]?.map((c) => c.key)).toEqual(['label']);
  });

  it('a preview nested past the shared depth cap is rejected, objects and tables alike', () => {
    const base = {
      format: 'mapping-component',
      formatVersion: 4,
      id: 'obj',
      name: 'Obj',
      size: { width: 20, height: 20 },
      template: { type: 'frame', layout: { type: 'column' }, children: [] },
    };
    const errors = (preview: Raw) => validateComponent({ ...base, preview });
    expect(errors({ a: { b: { c: { d: { x: 'ok' } } } } })).toEqual([]);
    expect(errors({ a: { b: { c: { d: { e: { x: 'no' } } } } } }).length).toBeGreaterThan(
      0,
    );
    expect(errors({ a: { t: [{ u: [{ w: [{ z: 'ok' }] }] }] } })).toEqual([]);
    expect(
      errors({ a: { t: [{ u: [{ w: [{ y: [{ z: 'no' }] }] }] }] } }).length,
    ).toBeGreaterThan(0);
  });
});
