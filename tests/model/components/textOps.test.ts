// The six text operations (TX1 of #3288, decisions 4 to 6): `$length`, `$charAt`, `$slice`, `$upper`,
// `$lower` and `$trim`, evaluated with `evaluate`, `evaluateText` and `evaluateCondition`.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  Expr,
  FieldValues,
} from '../../../src/model/components/componentFormat';
import {
  evaluate,
  evaluateCondition,
  evaluateText,
} from '../../../src/model/components/expressions';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { parseComponent } from '../../../src/model/components/parseComponent';
import type { FrameNode, SceneNode, TextNode } from '../../../src/model/components/scene';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const f = (key: string): Raw => ({ $field: key });
const len = (operand: unknown): Expr<number> => ({ $length: operand }) as Expr<number>;
const num = (expr: unknown, values: FieldValues = {}): number =>
  evaluate<number>(expr as Expr<number>, values, -1);
const str = (expr: unknown, values: FieldValues = {}): string =>
  evaluate<string>(expr as Expr<string>, values, '<none>');

describe('$length', () => {
  it('counts the characters of a text', () => {
    expect(num(len(f('t')), { t: '1234' })).toBe(4);
  });

  it('is 0 for an empty, a missing and a spaces-only field', () => {
    expect(num(len(f('t')), { t: '' })).toBe(0);
    expect(num(len(f('t')), {})).toBe(0);
    expect(num(len(f('t')), { t: '   ' })).toBe(0);
  });

  it('counts the text of a number (12.5 is 4)', () => {
    expect(num(len(f('t')), { t: 12.5 })).toBe(4);
  });

  it('is 0 for a table value', () => {
    expect(num(len(f('t')), { t: [{ a: 'x' }] })).toBe(0);
  });

  it('counts graphemes: an e with an accent plus an emoji is 2', () => {
    expect(num(len(f('t')), { t: 'é\u{1F44D}' })).toBe(2);
  });

  it('is a number in a comparison: false in every cell of an empty PIN', () => {
    const cond = { $lt: [f('$index'), len(f('code'))] };
    expect(evaluateCondition(cond as never, { $index: 0, code: '' })).toBe(false);
    expect(evaluateCondition(cond as never, { $index: 0, code: '12' })).toBe(true);
    expect(evaluateCondition(cond as never, { $index: 2, code: '12' })).toBe(false);
  });
});

describe('$charAt', () => {
  const at = (index: unknown) => ({ $charAt: [f('t'), index] });

  it('reads the first, the last and a negative index', () => {
    expect(str(at(0), { t: 'abcd' })).toBe('a');
    expect(str(at(3), { t: 'abcd' })).toBe('d');
    expect(str(at(-1), { t: 'abcd' })).toBe('d');
  });

  it('takes the integer part of the index (1.9 is 1)', () => {
    expect(str(at(1.9), { t: 'abcd' })).toBe('b');
  });

  it('gives no value out of range (so the fallback)', () => {
    expect(str(at(4), { t: 'abcd' })).toBe('<none>');
    expect(str(at(-5), { t: 'abcd' })).toBe('<none>');
  });

  it('gives no value when the index has no value', () => {
    expect(str(at(f('missing')), { t: 'abcd' })).toBe('<none>');
    expect(str(at('x'), { t: 'abcd' })).toBe('<none>');
  });

  it('counts graphemes', () => {
    expect(str(at(1), { t: 'aéb' })).toBe('é');
  });
});

describe('$slice', () => {
  const slice = (...operands: unknown[]) => ({ $slice: [f('t'), ...operands] });

  it('cuts [start, end)', () => {
    expect(str(slice(0, 2), { t: '1234' })).toBe('12');
  });

  it('a negative start counts from the end', () => {
    expect(str(slice(-4), { t: '1234567890' })).toBe('7890');
  });

  it('without an end it goes to the end', () => {
    expect(str(slice(2), { t: '1234' })).toBe('34');
  });

  it('a start at or after the end is empty, so no value', () => {
    expect(str(slice(3, 1), { t: '1234' })).toBe('<none>');
    expect(str(slice(9), { t: '1234' })).toBe('<none>');
  });

  it('an end beyond the text is clamped', () => {
    expect(str(slice(1, 99), { t: '1234' })).toBe('234');
  });

  it('an index with no value gives no value', () => {
    expect(str(slice(f('missing')), { t: '1234' })).toBe('<none>');
  });
});

describe('$upper, $lower and $trim', () => {
  it('change the case, with the plain Unicode mapping ("ß" is "SS")', () => {
    expect(str({ $upper: f('t') }, { t: 'abc' })).toBe('ABC');
    expect(str({ $upper: f('t') }, { t: 'ß' })).toBe('SS');
    expect(str({ $lower: f('t') }, { t: 'ABC' })).toBe('abc');
  });

  it('$trim cuts the spaces at both ends; only spaces is no value', () => {
    expect(str({ $trim: f('t') }, { t: '  ab c ' })).toBe('ab c');
    expect(str({ $trim: { $concat: ['  ', ' '] } }, {})).toBe('<none>');
  });

  it('an empty operand is no value', () => {
    expect(str({ $upper: f('t') }, {})).toBe('<none>');
  });
});

describe('nesting and $concat', () => {
  it('$upper of $charAt of $trim: the initial of a name', () => {
    const initial = { $upper: { $charAt: [{ $trim: f('name') }, 0] } };
    expect(str(initial, { name: '  ana souza' })).toBe('A');
  });

  it('no value is empty text inside a $concat', () => {
    const e = { $concat: [{ $charAt: [f('t'), 9] }, '-', { $length: f('t') }] };
    expect(str(e, { t: 'ab' })).toBe('-2');
  });

  it('evaluateText gives the fallback for no value', () => {
    expect(evaluateText({ $charAt: [f('t'), 5] } as never, { t: 'ab' }, '·')).toBe('·');
    expect(evaluateText({ $length: f('t') } as never, { t: 'abc' }, '·')).toBe('3');
  });
});

describe('the PIN case: a counted repeat through instantiate', () => {
  const cell: Raw = {
    type: 'frame',
    name: 'cell',
    layout: { type: 'row' },
    width: 20,
    height: 20,
    fill: {
      $if: { $lt: [f('$index'), len(f('code'))] },
      then: '#112233',
      else: '#eeeeee',
    },
    children: [
      {
        type: 'text',
        text: { $charAt: [f('code'), f('$index')] },
        font: { size: 10, lineHeight: 12 },
      },
    ],
  };
  const raw: Raw = {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'pin',
    name: 'Pin',
    size: { width: 200, height: 40 },
    template: {
      type: 'frame',
      layout: { type: 'row' },
      children: [{ type: 'repeat', name: 'cells', count: 4, template: cell }],
    },
  };

  it('draws one character per cell, with the filled look only on the first two', () => {
    const parsed = parseComponent(raw);
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    const component: ComponentFile = parsed.component;
    const { root } = instantiate(
      component,
      { code: '12' },
      { x: 0, y: 0, width: 200, height: 40 },
      { measure: approximateMeasurer },
    );
    const cells = ((root as FrameNode).children[0] as FrameNode).children;
    expect(cells).toHaveLength(4);
    const texts = cells.map((c) => {
      const n = (c as FrameNode).children[0] as SceneNode | undefined;
      return n?.type === 'text' ? (n as TextNode).text : undefined;
    });
    expect(texts).toEqual(['1', '2', '', '']);
    const fills = cells.map((c) => {
      const paint = (c as FrameNode).fills[0];
      return paint?.type === 'solid' ? paint.color : undefined;
    });
    expect(fills).toEqual(['#112233', '#112233', '#eeeeee', '#eeeeee']);
  });
});
