// The six text operations in the validator (TX1 of #3288, decisions 1, 2 and 7).
import { describe, expect, it } from 'vitest';
import { validateComponent } from '../../../src/model/components/parseComponent';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const V4 = 'only allowed with formatVersion 4';

function file(child: Raw, version = 4): Raw {
  return {
    format: 'mapping-component',
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 60 },
    template: { type: 'frame', children: [child] },
  };
}

const textNode = (expr: unknown): Raw => ({
  type: 'text',
  text: expr,
  font: { size: 10, lineHeight: 12 },
});
const problems = (child: Raw, version = 4): string[] =>
  validateComponent(file(child, version));
const f = (key: string): Raw => ({ $field: key });

function expectProblem(list: string[], path: string, fragment: string): void {
  const found = list.find((p) => p.startsWith(`${path}: `));
  expect(found, `problems: ${JSON.stringify(list)}`).toBeDefined();
  expect(found).toContain(fragment);
}

describe('text operations: valid forms in formatVersion 4', () => {
  it.each([
    ['$length', { $length: f('t') }],
    ['$charAt', { $charAt: [f('t'), 0] }],
    ['$slice with two', { $slice: [f('t'), -4] }],
    ['$slice with three', { $slice: [f('t'), 0, 2] }],
    ['$upper', { $upper: f('t') }],
    ['$lower', { $lower: f('t') }],
    ['$trim', { $trim: f('t') }],
    ['$upper of $charAt of $trim', { $upper: { $charAt: [{ $trim: f('t') }, 0] } }],
    ['a number as the text', { $upper: 12 }],
    ['inside a $concat', { $concat: [{ $length: f('t') }, '/', { $upper: f('t') }] }],
  ])('%s', (_name, expr) => {
    expect(problems(textNode(expr))).toEqual([]);
  });

  it('$length in a comparison and in a count, and $index in an index, inside a repeat', () => {
    expect(
      problems({
        type: 'repeat',
        count: { $length: f('code') },
        template: {
          type: 'frame',
          visible: { $lt: [f('$index'), { $length: f('code') }] },
          children: [textNode({ $charAt: [f('code'), f('$index')] })],
        },
      }),
    ).toEqual([]);
  });

  it('$charAt is valid in a color position, as $concat is', () => {
    expect(
      problems({ type: 'rect', width: 10, height: 10, fill: { $charAt: [f('c'), 0] } }),
    ).toEqual([]);
  });

  it('let and $var around a text operation are valid', () => {
    const raw = file({
      type: 'frame',
      let: { name: f('name') },
      children: [textNode({ $upper: { $charAt: [{ $var: 'name' }, 0] } })],
    });
    expect(validateComponent(raw)).toEqual([]);
  });
});

describe('text operations: version', () => {
  it.each([
    ['$length', { $length: f('t') }],
    ['$charAt', { $charAt: [f('t'), 0] }],
    ['$slice', { $slice: [f('t'), 0] }],
    ['$upper', { $upper: f('t') }],
    ['$lower', { $lower: f('t') }],
    ['$trim', { $trim: f('t') }],
  ])('%s in a version 3 component is only allowed with formatVersion 4', (op, expr) => {
    expectProblem(problems(textNode(expr), 3), `template.children[0].text.${op}`, V4);
  });
});

describe('text operations: operands', () => {
  it('a list in $upper, $lower, $trim or $length needs 1 operand', () => {
    for (const op of ['$length', '$upper', '$lower', '$trim'])
      expectProblem(
        problems(textNode({ [op]: [f('t'), f('u')] })),
        `template.children[0].text.${op}`,
        'needs 1 operand',
      );
  });

  it('$charAt and $slice without a list expect a list of operands', () => {
    expectProblem(
      problems(textNode({ $charAt: f('t') })),
      'template.children[0].text.$charAt',
      'expected a list of operands',
    );
    expectProblem(
      problems(textNode({ $slice: 'x' })),
      'template.children[0].text.$slice',
      'expected a list of operands',
    );
  });

  it('$charAt needs 2 operands', () => {
    expectProblem(
      problems(textNode({ $charAt: [f('t')] })),
      'template.children[0].text.$charAt',
      'needs 2 operands',
    );
    expectProblem(
      problems(textNode({ $charAt: [f('t'), 0, 1] })),
      'template.children[0].text.$charAt',
      'needs 2 operands',
    );
  });

  it('$slice needs 2 or 3 operands', () => {
    expectProblem(
      problems(textNode({ $slice: [f('t')] })),
      'template.children[0].text.$slice',
      'needs 2 or 3 operands',
    );
    expectProblem(
      problems(textNode({ $slice: [f('t'), 0, 1, 2] })),
      'template.children[0].text.$slice',
      'needs 2 or 3 operands',
    );
  });

  it('a text operand that is a boolean is expected text or a number, at its path', () => {
    expectProblem(
      problems(textNode({ $upper: true })),
      'template.children[0].text.$upper',
      'expected text or a number',
    );
    expectProblem(
      problems(textNode({ $charAt: [true, 0] })),
      'template.children[0].text.$charAt[0]',
      'expected text or a number',
    );
  });

  it('an index that is text must be a number, at its path', () => {
    expectProblem(
      problems(textNode({ $charAt: [f('t'), 'x'] })),
      'template.children[0].text.$charAt[1]',
      'must be a number',
    );
    expectProblem(
      problems(textNode({ $slice: [f('t'), 0, 'y'] })),
      'template.children[0].text.$slice[2]',
      'must be a number',
    );
  });

  it('more than one operator in an expression is refused', () => {
    expectProblem(
      problems(textNode({ $upper: f('t'), $lower: f('t') })),
      'template.children[0].text',
      'more than one operator',
    );
  });
});

describe('text operations: positions', () => {
  it('$length in a color position is only valid where a number is expected', () => {
    const list = problems({
      type: 'rect',
      width: 10,
      height: 10,
      fill: { $length: f('c') },
    });
    expectProblem(
      list,
      'template.children[0].fill',
      '$length is only valid where a number is expected',
    );
  });

  it('the image src refuses a text operation with its usual text', () => {
    const list = problems({
      type: 'image',
      width: 10,
      height: 10,
      src: { $upper: f('s') },
    });
    expectProblem(
      list,
      'template.children[0].src',
      'src only accepts literal text or { "$field": "<field>" }',
    );
  });
});
