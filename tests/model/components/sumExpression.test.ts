// Format 4, stage #5128 (C1): the evaluation of `$sum` (decision 25): the total of a column, the running sum inside a
// `repeat` over the same table, and a donut drawn from one `table` field.
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_FORMAT,
  type ComponentFile,
  type Expr,
  type FieldValues,
} from '../../../src/model/components/componentFormat';
import {
  evaluate,
  referencedFields,
  repeatInnerFields,
} from '../../../src/model/components/expressions';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { arcPath } from '../../../src/model/components/arc';
import { parseComponent } from '../../../src/model/components/parseComponent';
import type { FrameNode, PathNode, SceneNode } from '../../../src/model/components/scene';
import { resolveTokens } from '../../../src/model/components/tokens';

type Raw = Record<string, unknown>;

const SLICES = [
  { label: 'a', value: 10 },
  { label: 'b', value: 30 },
  { label: 'c', value: 60 },
];

const sum = (extra: Raw = {}, field = 'slices'): Expr<number> =>
  ({ $sum: { field, template: { $field: 'value' }, ...extra } }) as Expr<number>;

const num = (expr: Expr<number>, values: FieldValues): number | undefined =>
  evaluate<number | undefined>(expr, values, undefined);

describe('$sum: the total', () => {
  it('adds the template of every row', () => {
    expect(num(sum(), { slices: SLICES })).toBe(100);
    expect(num(sum({ range: 'all' }), { slices: SLICES })).toBe(100);
  });

  it('reads the row scope: the columns, `$index` and the type fields', () => {
    const weighted = sum({ template: { $mul: [{ $field: 'value' }, { $field: 'k' }] } });
    expect(num(weighted, { slices: SLICES, k: 2 })).toBe(200);
    const byIndex = sum({ template: { $field: '$index' } });
    expect(num(byIndex, { slices: SLICES })).toBe(0 + 1 + 2);
  });

  it('a column shadows a type field of the same name', () => {
    expect(num(sum(), { slices: SLICES, value: 1000 })).toBe(100);
  });

  it('a cell that is not a finite number adds 0', () => {
    const rows = [
      { value: 5 },
      { value: 'x' },
      { value: null },
      {},
      { value: '7' },
      { value: Number.POSITIVE_INFINITY },
      { value: 3 },
    ];
    expect(num(sum(), { slices: rows })).toBe(5 + 7 + 3);
  });

  it('an empty or missing table gives 0', () => {
    expect(num(sum(), { slices: [] })).toBe(0);
    expect(num(sum(), {})).toBe(0);
    expect(num(sum(), { slices: 'text' as never })).toBe(0);
  });

  it('works as an operand of the arithmetic', () => {
    const share = { $div: [{ $field: 'part' }, sum()] } as Expr<number>;
    expect(num(share, { slices: SLICES, part: 25 })).toBe(0.25);
  });

  it('cites the table field and the type fields its template reads, so the drawing redraws', () => {
    const expr = sum({ template: { $mul: [{ $field: 'value' }, { $field: 'k' }] } });
    expect([...referencedFields(expr)].sort()).toEqual(['slices']);
    expect([...repeatInnerFields(expr)].sort()).toEqual(['k', 'value']);
  });
});

// ---------------------------------------------------------------------------------------
// The running sum inside a `repeat`, and the donut
// ---------------------------------------------------------------------------------------

function file(template: unknown): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: 4,
    id: 'donut',
    name: 'Donut',
    size: { width: 100, height: 100 },
    template,
  };
}

function parse(template: Raw): ComponentFile {
  const r = parseComponent(file(template));
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.component;
}

const TOTAL = sum() as unknown as Raw;
const BEFORE = sum({ range: 'before' }) as unknown as Raw;
const THROUGH = sum({ range: 'through' }) as unknown as Raw;
const turn = (part: Raw): Raw => ({ $mul: [360, { $div: [part, TOTAL] }] });

/** One arc per row: starts at `360 × before / all`, sweeps `360 × value / all`. */
const DONUT: Raw = {
  type: 'frame',
  layout: { type: 'none' },
  width: 100,
  height: 100,
  children: [
    {
      type: 'repeat',
      field: 'slices',
      template: {
        type: 'frame',
        children: [
          {
            type: 'ellipse',
            width: 100,
            height: 100,
            startAngle: turn(BEFORE),
            sweepAngle: turn({ $field: 'value' }),
            stroke: { color: '#7C3AED', width: 8 },
          },
        ],
      },
    },
  ],
};

function rowsOfDrawing(values: FieldValues, template: Raw = DONUT): SceneNode[] {
  const tokens = resolveTokens({ modes: ['light'], values: {} }, {}, 'light');
  const drawn = instantiate(
    parse(template),
    values,
    { x: 0, y: 0, width: 100, height: 100 },
    { measure: approximateMeasurer, tokens },
  );
  const repeated = (drawn.root as FrameNode).children[0] as FrameNode;
  return repeated.children as SceneNode[];
}

/** The arc of each row of the donut: an `ellipse` with `sweepAngle` is drawn as a `path`. */
const arcs = (values: FieldValues): PathNode[] =>
  rowsOfDrawing(values).map((row) => (row as FrameNode).children[0] as PathNode);

/** The `d` the 100 × 100 ring has from `start` for `sweep` degrees (the donut's stroke is 8 wide, inside). */
const ringArc = (start: number, sweep: number): string =>
  arcPath({
    width: 100,
    height: 100,
    startAngle: start,
    sweepAngle: sweep,
    stroke: { width: 8, align: 'inside' },
  });

describe('$sum: the running sum inside a repeat', () => {
  it('`before` is the sum of the rows above the current one (row 0 gives 0) and `through` includes it', () => {
    const probe = (range: string): Raw => ({
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'repeat',
          field: 'slices',
          template: {
            type: 'frame',
            width: sum({ range }) as unknown as Raw,
            height: 4,
            children: [],
          },
        },
      ],
    });
    const widths = (range: string): number[] =>
      rowsOfDrawing({ slices: SLICES }, probe(range)).map(
        (n) => (n as { width: number }).width,
      );
    expect(widths('before')).toEqual([0, 10, 40]);
    expect(widths('through')).toEqual([10, 40, 100]);
    expect(widths('all')).toEqual([100, 100, 100]);
  });

  it('a donut of 4 slices draws four arcs that close the circle', () => {
    const four = [{ value: 10 }, { value: 20 }, { value: 30 }, { value: 40 }];
    const drawn = arcs({ slices: four });
    expect(drawn).toHaveLength(4);
    // 360 × before / all and 360 × value / all: each arc starts where the previous one ends, the last ends at 360.
    expect(drawn.map((arc) => arc.d)).toEqual([
      ringArc(0, 36),
      ringArc(36, 72),
      ringArc(108, 108),
      ringArc(216, 144),
    ]);
    expect(new Set(drawn.map((arc) => arc.d)).size).toBe(4);
  });

  it('redraws when a row changes', () => {
    expect(arcs({ slices: SLICES }).map((arc) => arc.d)).toEqual([
      ringArc(0, 36),
      ringArc(36, 108),
      ringArc(144, 216),
    ]);
    // The first slice grows from 10 to 110 of a 200 total: 360 × 110 / 200 = 198, the others start after it.
    const edited = SLICES.map((s, i) => (i === 0 ? { ...s, value: 110 } : s));
    expect(arcs({ slices: edited }).map((arc) => arc.d)).toEqual([
      ringArc(0, 198),
      ringArc(198, 54),
      ringArc(252, 108),
    ]);
  });

  it('a table with a zero total draws nothing and no warning', () => {
    const drawn = arcs({ slices: [{ value: 0 }, { value: 0 }] });
    for (const node of drawn) expect(node.d ?? '').toBe('');
  });

  it('`through` minus `before` is the row itself', () => {
    const expr = {
      $sub: [THROUGH, BEFORE],
    };
    const probe: Raw = {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'repeat',
          field: 'slices',
          template: { type: 'frame', width: expr, height: 4, children: [] },
        },
      ],
    };
    const widths = rowsOfDrawing({ slices: SLICES }, probe).map(
      (n) => (n as { width: number }).width,
    );
    expect(widths).toEqual([10, 30, 60]);
  });

  it('inside a nested repeat the running sum follows the row of the table it names', () => {
    const groups = [
      { name: 'g1', items: [{ value: 1 }, { value: 2 }] },
      { name: 'g2', items: [{ value: 10 }, { value: 20 }, { value: 30 }] },
    ];
    const probe: Raw = {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'repeat',
          field: 'groups',
          template: {
            type: 'frame',
            children: [
              {
                type: 'repeat',
                field: 'items',
                template: {
                  type: 'frame',
                  width: sum({ range: 'through' }, 'items') as unknown as Raw,
                  height: 4,
                  children: [],
                },
              },
            ],
          },
        },
      ],
    };
    const tokens = resolveTokens({ modes: ['light'], values: {} }, {}, 'light');
    const drawn = instantiate(
      parse(probe),
      { groups },
      { x: 0, y: 0, width: 100, height: 100 },
      { measure: approximateMeasurer, tokens },
    );
    const outer = (drawn.root as FrameNode).children[0] as FrameNode;
    const widths = outer.children.map((g) =>
      ((g as FrameNode).children[0] as FrameNode).children.map(
        (n) => (n as unknown as { width: number }).width,
      ),
    );
    expect(widths).toEqual([
      [1, 3],
      [10, 30, 60],
    ]);
  });
});
