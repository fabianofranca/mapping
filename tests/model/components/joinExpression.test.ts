// Format 4, stage #3436 (CL5): the evaluation of `$join` (the rows of a `table` field joined into one text) with the row
// scope of decision 8: the row's columns (which shadow a type field of the same name) and `$index`.
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_FORMAT,
  type ComponentFile,
  type Expr,
  type FieldValues,
} from '../../../src/model/components/componentFormat';
import {
  evaluate,
  evaluateText,
  referencedFields,
  repeatInnerFields,
} from '../../../src/model/components/expressions';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { parseComponent } from '../../../src/model/components/parseComponent';
import type { FrameNode, PathNode, SceneNode } from '../../../src/model/components/scene';
import { resolveTokens } from '../../../src/model/components/tokens';

type Raw = Record<string, unknown>;

const ROWS = [
  { label: 'a', n: 1 },
  { label: 'b', n: 2 },
  { label: 'c', n: 3 },
];

const join = (extra: Raw = {}, field = 'rows'): Expr<string> =>
  ({ $join: { field, template: { $field: 'label' }, ...extra } }) as Expr<string>;

const text = (expr: Expr<string>, values: FieldValues, fallback = ''): string =>
  evaluate<string>(expr, values, fallback);

describe('$join: the rows joined', () => {
  it('joins the template of each row, in the table order, with no separator by default', () => {
    expect(text(join(), { rows: ROWS })).toBe('abc');
  });

  it('puts the separator between the parts, never after the last', () => {
    expect(text(join({ separator: ', ' }), { rows: ROWS })).toBe('a, b, c');
    expect(text(join({ separator: '' }), { rows: ROWS })).toBe('abc');
  });

  it('reads a number part as its text, and a part with no value as empty text', () => {
    expect(
      text(join({ template: { $field: 'n' }, separator: '-' }), { rows: ROWS }),
    ).toBe('1-2-3');
    const gaps = [{ label: 'a' }, { label: null }, { label: 'c' }];
    expect(text(join({ separator: '|' }), { rows: gaps })).toBe('a||c');
    const math = { $mul: [{ $field: 'n' }, 0.5] };
    expect(text(join({ template: math, separator: ' ' }), { rows: ROWS })).toBe(
      '0.5 1 1.5',
    );
  });

  it('gives the row index from 0 in `$index`', () => {
    const template = {
      $if: { $lt: [{ $field: '$index' }, 1] },
      then: 'M',
      else: 'L',
    };
    expect(text(join({ template, separator: ' ' }), { rows: ROWS })).toBe('M L L');
    expect(
      text(join({ template: { $field: '$index' }, separator: ',' }), { rows: ROWS }),
    ).toBe('0,1,2');
  });

  it('lets a column shadow a type field of the same name, and reads the other type fields', () => {
    const values: FieldValues = { rows: ROWS, label: 'type', scale: 10 };
    const template = {
      $concat: [{ $field: 'label' }, { $mul: [{ $field: 'n' }, { $field: 'scale' }] }],
    };
    expect(text(join({ template, separator: ' ' }), values)).toBe('a10 b20 c30');
  });

  it('a column the row lacks is empty (it still shadows the type field), not the type field', () => {
    const values: FieldValues = { rows: [{ label: 'a' }, { n: 2 }], label: 'type' };
    expect(text(join({ separator: '|' }), values)).toBe('a|');
  });

  it('does not leak the row scope: the values of the instance are untouched', () => {
    const values: FieldValues = { rows: ROWS, label: 'type' };
    text(join(), values);
    expect(values.label).toBe('type');
    expect('$index' in values).toBe(false);
  });
});

describe('$join: no value', () => {
  it('an empty table, a missing table and a value that is not a table are no value: the fallback applies', () => {
    expect(text(join(), { rows: [] }, 'FALLBACK')).toBe('FALLBACK');
    expect(text(join(), {}, 'FALLBACK')).toBe('FALLBACK');
    expect(text(join(), { rows: 'text' }, 'FALLBACK')).toBe('FALLBACK');
    expect(text(join(), { rows: null }, 'FALLBACK')).toBe('FALLBACK');
  });

  it('an empty result is no value, even with a separator', () => {
    const blanks = [{ label: '' }, { label: null }];
    expect(text(join(), { rows: blanks }, 'FALLBACK')).toBe('FALLBACK');
    expect(text(join({ separator: ',' }), { rows: [{ n: 1 }] }, 'FALLBACK')).toBe(
      'FALLBACK',
    );
  });

  it('the default of the position applies: `$if` and `$switch` branches, and `evaluateText`', () => {
    expect(evaluateText(join(), { rows: [] }, 'none')).toBe('none');
    expect(evaluateText(join(), { rows: ROWS }, 'none')).toBe('abc');
  });
});

describe('$join: inside other expressions', () => {
  it('is a `$concat` part, with the other parts around it', () => {
    const expr = { $concat: ['<', join({ separator: '+' }), '>'] } as Expr<string>;
    expect(text(expr, { rows: ROWS })).toBe('<a+b+c>');
    expect(text(expr, { rows: [] })).toBe('<>');
  });

  it('is the operand of a text operation', () => {
    const upper = { $upper: join({ separator: '-' }) } as Expr<string>;
    expect(text(upper, { rows: ROWS })).toBe('A-B-C');
  });

  it('is the result of a `$if`', () => {
    const expr = {
      $if: { $has: 'rows' },
      then: join({ separator: ' ' }),
      else: 'empty',
    } as Expr<string>;
    expect(text(expr, { rows: ROWS })).toBe('a b c');
    expect(text(expr, { rows: [] })).toBe('empty');
  });
});

describe('$join: what it cites', () => {
  it('cites the table field and the type fields of its `separator`-free expressions, not the columns', () => {
    const expr = join({
      template: { $concat: [{ $field: 'label' }, { $field: 'scale' }] },
    });
    expect([...referencedFields(expr)]).toEqual(['rows']);
  });

  it('reports the names read in the `template` as inner fields (columns or type fields; `$index` is not a field)', () => {
    const expr = join({
      template: {
        $concat: [{ $field: 'label' }, { $field: '$index' }, { $field: 'scale' }],
      },
    });
    expect([...repeatInnerFields(expr)].sort()).toEqual(['label', 'scale']);
  });

  it('a type field read outside the `$join` is still cited', () => {
    const expr = { $concat: [{ $field: 'title' }, join()] };
    expect([...referencedFields(expr)].sort()).toEqual(['rows', 'title']);
  });
});

// ---------------------------------------------------------------------------------------
// In the scene: `path.d` and `clipPath.d`
// ---------------------------------------------------------------------------------------

function file(template: unknown): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: 4,
    id: 'c',
    name: 'C',
    size: { width: 200, height: 100 },
    template,
  };
}

function parse(template: Raw): ComponentFile {
  const r = parseComponent(file(template));
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.component;
}

const POINTS = [
  { x: 0, y: 0 },
  { x: 5, y: 10 },
  { x: 10, y: 4 },
];

/** `M x y L x y …` from the rows, the `M` for the first one. */
const LINE: Raw = {
  $join: {
    field: 'points',
    separator: ' ',
    template: {
      $concat: [
        { $if: { $lt: [{ $field: '$index' }, 1] }, then: 'M', else: 'L' },
        { $field: 'x' },
        ' ',
        { $mul: [{ $field: 'y' }, { $field: 'scale' }] },
      ],
    },
  },
};

const root = (child: Raw): Raw => ({
  type: 'frame',
  layout: { type: 'none' },
  children: [child],
});

function run(template: Raw, values: FieldValues) {
  const tokens = resolveTokens({ modes: ['light'], values: {} }, {}, 'light');
  const drawn = instantiate(
    parse(template),
    values,
    { x: 0, y: 0, width: 200, height: 100 },
    { measure: approximateMeasurer, tokens },
  );
  const node = (drawn.root as FrameNode).children[0] as SceneNode;
  return { node, warnings: drawn.warnings };
}

describe('$join in the scene', () => {
  const path: Raw = {
    type: 'path',
    d: LINE,
    viewBox: [10, 20],
    width: 50,
    height: 100,
    stroke: { color: '#7C3AED', width: 2 },
  };

  it('draws the `d` of a path from the rows, with the type field `scale` read in the template', () => {
    const { node, warnings } = run(root(path), { points: POINTS, scale: 2 });
    expect((node as PathNode).d).toBe('M0 0 L5 20 L10 8');
    expect(warnings).toEqual([]);
  });

  it('redraws when a row changes, and with another type field', () => {
    const d = (values: FieldValues): string =>
      (run(root(path), values).node as PathNode).d;
    const before = d({ points: POINTS, scale: 2 });
    const edited = POINTS.map((p, i) => (i === 1 ? { ...p, y: 6 } : p));
    expect(d({ points: edited, scale: 2 })).toBe('M0 0 L5 12 L10 8');
    expect(d({ points: edited, scale: 2 })).not.toBe(before);
    expect(d({ points: POINTS, scale: 1 })).toBe('M0 0 L5 10 L10 4');
  });

  it('an empty table draws the default of `d` (an empty path), with no warning', () => {
    const { node, warnings } = run(root(path), { points: [], scale: 2 });
    expect((node as PathNode).d).toBe('');
    expect(warnings).toEqual([]);
  });

  it('warns `field not provided` for the table only when it is not in the values; the names the template reads are row scope, never warned', () => {
    expect(run(root(path), { scale: 2 }).warnings).toEqual([
      'field not provided: points',
    ]);
    expect(run(root(path), { points: POINTS }).warnings).toEqual([]);
  });

  it('builds the `clipPath.d` of a frame', () => {
    const framed: Raw = {
      type: 'frame',
      width: 50,
      height: 20,
      layout: { type: 'none' },
      clipPath: { d: LINE, viewBox: [10, 20] },
      children: [],
    };
    const { node } = run(root(framed), { points: POINTS, scale: 2 });
    expect((node as FrameNode).clipPath?.d).toBe('M0 0 L5 20 L10 8');
  });
});
