// RN2 (#4198, decisions 9 and 10 of #4150): the `$startsWith` and `$valueKind` conditions.
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_FORMAT,
  type Condition,
} from '../../../src/model/components/componentFormat';
import { evaluateCondition, evaluate } from '../../../src/model/components/expressions';
import { validateComponent } from '../../../src/model/components/parseComponent';

const starts = (a: unknown, b: unknown) =>
  ({ $startsWith: [a, b] }) as unknown as Condition;
const kind = (a: unknown, k: unknown) => ({ $valueKind: [a, k] }) as unknown as Condition;
const field = (name: string) => ({ $field: name });

describe('$startsWith', () => {
  it('is true for a prefix and false otherwise, case-sensitive and with no trimming', () => {
    const run = (key: string) => evaluateCondition(starts(field('key'), '## '), { key });
    expect(run('## Request')).toBe(true);
    expect(run('##Request')).toBe(false);
    expect(run(' ## Request')).toBe(false);
    expect(evaluateCondition(starts('Hello', 'he'), {})).toBe(false);
    expect(evaluateCondition(starts('Hello', 'He'), {})).toBe(true);
    expect(evaluateCondition(starts('abc', 'abc'), {})).toBe(true);
    expect(evaluateCondition(starts('ab', 'abc'), {})).toBe(false);
  });

  it('is false when the first or the second text is empty', () => {
    expect(evaluateCondition(starts(field('key'), '## '), { key: '' })).toBe(false);
    expect(evaluateCondition(starts(field('key'), '## '), {})).toBe(false);
    expect(evaluateCondition(starts('abc', ''), {})).toBe(false);
    expect(evaluateCondition(starts('abc', field('missing')), {})).toBe(false);
    expect(evaluateCondition(starts('', ''), {})).toBe(false);
  });

  it('reads expressions and numbers as operands, like $concat parts', () => {
    expect(
      evaluateCondition(starts({ $concat: ['#', field('n')] }, '#4'), { n: 42 }),
    ).toBe(true);
    expect(evaluateCondition(starts(field('n'), '4'), { n: 42 })).toBe(true);
    expect(evaluateCondition(starts({ $upper: field('k') }, 'AB'), { k: 'abc' })).toBe(
      true,
    );
    expect(evaluateCondition(starts(field('a'), field('b')), { a: 'xyz', b: 'xy' })).toBe(
      true,
    );
  });

  it('reads the $field of a column inside a repeat row scope', () => {
    const rows = [{ key: '## A' }, { key: 'b' }, { key: '' }];
    expect(
      rows.map((row) => evaluateCondition(starts(field('key'), '## '), row)),
    ).toEqual([true, false, false]);
  });

  it('works in $if, $and, $or and $not', () => {
    const values = { key: '## A' };
    const cond = starts(field('key'), '## ');
    expect(evaluateCondition({ $not: cond }, values)).toBe(false);
    expect(evaluateCondition({ $and: [cond, { $has: 'key' }] }, values)).toBe(true);
    expect(evaluateCondition({ $or: [starts('x', 'y'), cond] }, values)).toBe(true);
    expect(evaluate({ $if: cond, then: 'yes', else: 'no' }, values, 'd')).toBe('yes');
  });
});

describe('$valueKind', () => {
  const is = (value: unknown, k: string) =>
    evaluateCondition(kind(field('value'), k), { value: value as string });
  const kinds = ['quoted', 'number', 'boolean', 'variable', 'text'];
  const kindOf = (value: unknown) => kinds.filter((k) => is(value, k));

  it('classifies a number', () => {
    expect(kindOf('42')).toEqual(['number']);
    expect(kindOf(42)).toEqual(['number']);
    expect(kindOf('-1.5e3')).toEqual(['number']);
    expect(kindOf('3.14')).toEqual(['number']);
    expect(kindOf('42 items')).toEqual(['text']);
  });

  it('classifies a quoted value', () => {
    expect(kindOf('"abc"')).toEqual(['quoted']);
    expect(kindOf('"a b"')).toEqual(['quoted']);
    expect(kindOf('""')).toEqual(['quoted']);
    expect(kindOf('"abc')).toEqual(['text']);
  });

  it('classifies a boolean', () => {
    expect(kindOf('true')).toEqual(['boolean']);
    expect(kindOf('false')).toEqual(['boolean']);
    expect(kindOf('True')).toEqual(['text']);
  });

  it('classifies a variable', () => {
    expect(kindOf('{{token}}')).toEqual(['variable']);
    expect(kindOf('{{ a.b }}')).toEqual(['variable']);
    expect(kindOf('{{token')).toEqual(['text']);
  });

  it('classifies a one-brace variable too (decision 10 of #4150): {userId}, but not a sentence or a bare brace', () => {
    expect(kindOf('{userId}')).toEqual(['variable']);
    expect(kindOf(' {user.id} ')).toEqual(['variable']);
    expect(kindOf('{two words}')).toEqual(['text']);
    expect(kindOf('{}')).toEqual(['text']);
    expect(kindOf('{"a":1}')).toEqual(['text']);
    expect(kindOf('{a,b}')).toEqual(['text']);
    expect(kindOf('{open')).toEqual(['text']);
  });

  it('trims the text first, and an empty text is no kind', () => {
    expect(is('  42  ', 'number')).toBe(true);
    expect(is(' "x" ', 'quoted')).toBe(true);
    for (const k of kinds) {
      expect(is('', k)).toBe(false);
      expect(is('   ', k)).toBe(false);
      expect(is(undefined, k)).toBe(false);
    }
  });

  it('reads an expression as the text operand', () => {
    expect(evaluateCondition(kind({ $concat: ['4', '2'] }, 'number'), {})).toBe(true);
  });

  it('colors a value through $if', () => {
    const color = {
      $if: kind(field('value'), 'number'),
      then: '#0B6E4F',
      else: '#1F2328',
    };
    const at = (value: unknown) => evaluate(color, { value: value as string }, '');
    expect(at('42')).toBe('#0B6E4F');
    expect(at('-1.5e3')).toBe('#0B6E4F');
    expect(at('42 items')).toBe('#1F2328');
  });
});

function component(child: Record<string, unknown>, version = 4): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 40 },
    template: { type: 'frame', layout: { type: 'none' }, children: [child] },
  };
}
const textNode = (extra: Record<string, unknown>) => ({
  type: 'text',
  text: 'x',
  ...extra,
});
const V4 = 'only allowed with formatVersion 4';

describe('$valueKind link (decision 10 of #4134)', () => {
  const isLink = (v: string | number) =>
    evaluateCondition(kind(field('v'), 'link'), { v });

  it('is true for a live link, trimmed first', () => {
    for (const v of [
      'https://example.com',
      'http://a.b/c?d=1',
      'mapping://p/m/aaaaaaaa',
      ' https://example.com ',
    ])
      expect(isLink(v)).toBe(true);
  });

  it('is false for anything that does not open', () => {
    for (const v of [
      'https://',
      'http://',
      'https://exa mple.com',
      '#anchor',
      'example.com',
      'https://a.b/\u0001c',
      '',
      42,
    ])
      expect(isLink(v)).toBe(false);
  });

  it('is not exclusive: a link is still text and the other kinds are unchanged', () => {
    const is = (v: string, k: string) => evaluateCondition(kind(field('v'), k), { v });
    expect(is('https://example.com', 'text')).toBe(true);
    expect(is('https://example.com', 'number')).toBe(false);
    expect(is('42', 'number')).toBe(true);
    expect(is('42', 'link')).toBe(false);
    expect(is('"x"', 'quoted')).toBe(true);
    expect(is('true', 'boolean')).toBe(true);
    expect(is('{a}', 'variable')).toBe(true);
  });

  it('still refuses "url"', () => {
    expect(
      validateComponent(component(textNode({ visible: kind(field('v'), 'url') }))),
    ).toEqual([
      'template.children[0].visible.$valueKind[1]: expected one of: quoted, number, boolean, variable, text, link',
    ]);
  });
});

describe('validation of the text conditions', () => {
  it('accepts both in visible, $if, $and and italic', () => {
    const cond = starts(field('key'), '## ');
    const vk = kind(field('value'), 'number');
    expect(validateComponent(component(textNode({ visible: cond })))).toEqual([]);
    expect(
      validateComponent(component(textNode({ visible: { $and: [cond, { $not: vk }] } }))),
    ).toEqual([]);
    expect(
      validateComponent(component(textNode({ text: { $if: vk, then: 'a', else: 'b' } }))),
    ).toEqual([]);
    expect(
      validateComponent(
        component(textNode({ font: { italic: starts(field('k'), '_') } })),
      ),
    ).toEqual([]);
  });

  it('wants a list of 2', () => {
    for (const bad of [[], ['a'], ['a', 'b', 'c']]) {
      expect(
        validateComponent(component(textNode({ visible: { $startsWith: bad } }))),
      ).toEqual(['template.children[0].visible.$startsWith: needs 2 operands']);
    }
    expect(
      validateComponent(component(textNode({ visible: { $startsWith: 'a' } }))),
    ).toEqual(['template.children[0].visible.$startsWith: expected a list of operands']);
    expect(
      validateComponent(component(textNode({ visible: { $valueKind: ['a'] } }))),
    ).toEqual(['template.children[0].visible.$valueKind: needs 2 operands']);
  });

  it('checks the operands as text expressions', () => {
    expect(
      validateComponent(component(textNode({ visible: { $startsWith: [true, 'a'] } }))),
    ).toEqual(['template.children[0].visible.$startsWith[0]: expected text or a number']);
  });

  it('wants a literal kind among the six', () => {
    for (const k of ['quoted', 'number', 'boolean', 'variable', 'text', 'link'])
      expect(
        validateComponent(component(textNode({ visible: kind(field('v'), k) }))),
      ).toEqual([]);
    const issues = validateComponent(
      component(textNode({ visible: kind(field('v'), 'date') })),
    ) as string[];
    expect(issues).toHaveLength(1);
    expect(issues[0]).toBe(
      'template.children[0].visible.$valueKind[1]: expected one of: quoted, number, boolean, variable, text, link',
    );
    expect(
      validateComponent(component(textNode({ visible: kind(field('v'), field('k')) }))),
    ).toHaveLength(1);
  });

  it('is only allowed with formatVersion 4', () => {
    expect(
      validateComponent(component(textNode({ visible: starts('a', 'b') }), 3)),
    ).toContain(`template.children[0].visible.$startsWith: ${V4}`);
    expect(
      validateComponent(component(textNode({ visible: kind('a', 'number') }), 3)),
    ).toContain(`template.children[0].visible.$valueKind: ${V4}`);
  });
});
