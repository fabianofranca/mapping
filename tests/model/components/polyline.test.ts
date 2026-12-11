// Format 4, stage #3436 (CL3): the `polyline` node. `polylineGeometry` (pure) maps the rows' points to the box and gives the
// path data of the line and the area; `instantiate` builds the scene `group` of decision 11 from a `table` field.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import type {
  ComponentFile,
  FieldValues,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { parseComponent } from '../../../src/model/components/parseComponent';
import {
  dataRangeOf,
  polylineGeometry,
  polylinePointsOf,
} from '../../../src/model/components/polyline';
import type { FrameNode, GroupNode, PathNode } from '../../../src/model/components/scene';
import { resolveTokens } from '../../../src/model/components/tokens';

type Raw = Record<string, unknown>;

const NO_BOUNDS = {};
const p = (x: number, y: number) => ({ x, y });

describe('polylineGeometry: the mapping to the box (decision 10)', () => {
  it('maps the data range to the box, larger values going up', () => {
    const g = polylineGeometry([p(0, 0), p(1, 10), p(2, 5)], NO_BOUNDS, 100, 50);
    expect(g.line).toBe('M0 50 L50 0 L100 25');
    expect(g.area).toBe('M0 50 L50 0 L100 25 L100 50 L0 50 Z');
  });

  it('uses the pinned bounds instead of the data (and an unpinned one stays the data)', () => {
    const points = [p(0, 0), p(1, 10), p(2, 5)];
    const pinned = polylineGeometry(
      points,
      { xMin: 0, xMax: 4, yMin: 0, yMax: 20 },
      100,
      50,
    );
    expect(pinned.line).toBe('M0 50 L25 25 L50 37.5');
    const half = polylineGeometry(points, { yMax: 20 }, 100, 50);
    expect(half.line).toBe('M0 50 L50 25 L100 37.5');
  });

  it('puts every point in the middle of an axis whose min equals its max', () => {
    expect(polylineGeometry([p(0, 5), p(1, 5)], NO_BOUNDS, 100, 50).line).toBe(
      'M0 25 L100 25',
    );
    expect(polylineGeometry([p(3, 1), p(3, 2)], NO_BOUNDS, 100, 50).line).toBe(
      'M50 50 L50 0',
    );
    expect(polylineGeometry([p(0, 2), p(1, 9)], { yMin: 4, yMax: 4 }, 100, 50).line).toBe(
      'M0 25 L100 25',
    );
  });

  it('flips an axis whose min is greater than its max', () => {
    const points = [p(0, 0), p(1, 10)];
    expect(polylineGeometry(points, { yMin: 10, yMax: 0 }, 100, 50).line).toBe(
      'M0 0 L100 50',
    );
    expect(polylineGeometry(points, { xMin: 1, xMax: 0 }, 100, 50).line).toBe(
      'M100 50 L0 0',
    );
  });

  it('does not clamp values outside the range', () => {
    const g = polylineGeometry([p(0, 0), p(1, 20)], { yMin: 0, yMax: 10 }, 100, 50);
    expect(g.line).toBe('M0 50 L100 -50');
  });

  it('mirrors the points horizontally inside the box', () => {
    const g = polylineGeometry([p(0, 0), p(1, 10)], NO_BOUNDS, 100, 50, { mirror: true });
    expect(g.line).toBe('M100 50 L0 0');
    expect(g.area).toBe('M100 50 L0 0 L0 50 L100 50 Z');
  });

  it('keeps the numbers short', () => {
    const g = polylineGeometry([p(0, 0), p(3, 1)], { xMax: 9 }, 100, 50);
    expect(g.line).toBe('M0 50 L33.3333 0');
  });
});

describe('polylineGeometry: gaps and runs', () => {
  it('treats a point whose mapped coordinate overflows as a gap', () => {
    const g = polylineGeometry(
      [p(0, 0), p(1, 1), p(2, 5), p(3, 6)],
      { yMin: 0, yMax: 1e-320 },
      100,
      50,
    );
    expect(g.line).not.toMatch(/Infinity|NaN/);
    expect(g.area).not.toMatch(/Infinity|NaN/);
  });

  const points = [p(0, 0), p(1, 4), undefined, p(3, 8), p(4, 0)];

  it('breaks the line and the area at a gap and goes on from the next valid point', () => {
    const g = polylineGeometry(points, NO_BOUNDS, 100, 40);
    expect(g.line).toBe('M0 40 L25 20 M75 0 L100 40');
    expect(g.area).toBe('M0 40 L25 20 L25 40 L0 40 Z M75 0 L100 40 L100 40 L75 40 Z');
  });

  it('draws nothing for a run of one valid point, and keeps the others', () => {
    const g = polylineGeometry([p(0, 0), p(1, 4), undefined, p(3, 8)], NO_BOUNDS, 90, 40);
    expect(g.line).toBe('M0 40 L30 20');
  });

  it('still takes the range from an isolated valid point', () => {
    const g = polylineGeometry(
      [p(0, 0), p(1, 0), undefined, p(4, 8)],
      NO_BOUNDS,
      100,
      40,
    );
    expect(g.line).toBe('M0 40 L25 40');
  });

  it('draws nothing with fewer than 2 valid points, with none or with only gaps', () => {
    const none = { line: '', area: '' };
    expect(polylineGeometry([], NO_BOUNDS, 100, 50)).toEqual(none);
    expect(polylineGeometry([p(1, 1)], NO_BOUNDS, 100, 50)).toEqual(none);
    expect(polylineGeometry([undefined, undefined], NO_BOUNDS, 100, 50)).toEqual(none);
    expect(polylineGeometry([p(1, 1), undefined, p(2, 2)], NO_BOUNDS, 100, 50)).toEqual(
      none,
    );
  });
});

// ---------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------

function file(template: unknown): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: 4,
    id: 'chart',
    name: 'Chart',
    size: { width: 200, height: 100 },
    template,
  };
}

function parse(template: Raw): ComponentFile {
  const r = parseComponent(file(template));
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.component;
}

const ROWS = [
  { day: 0, sales: 0 },
  { day: 1, sales: 10 },
  { day: 2, sales: 5 },
];

/** The polyline node; a key given as `undefined` is left out. */
const line = (extra: Raw = {}): Raw =>
  Object.fromEntries(
    Object.entries({
      type: 'polyline',
      field: 'rows',
      x: { $field: 'day' },
      y: { $field: 'sales' },
      width: 100,
      height: 50,
      fill: '#cce',
      stroke: { color: '#00f', width: 2 },
      ...extra,
    }).filter(([, value]) => value !== undefined),
  );

const root = (child: Raw, extra: Raw = {}): Raw => ({
  type: 'frame',
  layout: { type: 'none' },
  children: [child],
  ...extra,
});

function run(template: Raw, values: FieldValues = { rows: ROWS }) {
  const tokens = resolveTokens({ modes: ['light'], values: {} }, {}, 'light');
  const drawn = instantiate(
    parse(template),
    values,
    { x: 0, y: 0, width: 200, height: 100 },
    { measure: approximateMeasurer, tokens },
  );
  const group = (drawn.root as FrameNode).children[0] as GroupNode;
  const paths = group.children as PathNode[];
  return {
    group,
    paths,
    area: paths.find((n) => n.name === 'area'),
    stroke: paths.find((n) => n.name === 'line'),
    warnings: drawn.warnings,
  };
}

describe('polyline in the scene (decision 11)', () => {
  it('becomes a group with the area and the line as paths in the node local space', () => {
    const { group, area, stroke } = run(root(line()));
    expect(group.type).toBe('group');
    expect(group.width).toBe(100);
    expect(group.height).toBe(50);
    expect(group.fills).toEqual([]);
    expect(group.effects).toEqual([]);
    expect(group.children.map((n) => n.name)).toEqual(['area', 'line']);
    expect(area?.d).toBe('M0 50 L50 0 L100 25 L100 50 L0 50 Z');
    expect(stroke?.d).toBe('M0 50 L50 0 L100 25');
  });

  it('paints the area with the fill and no stroke, and the line with the stroke and no fill', () => {
    const { area, stroke } = run(root(line()));
    expect(area?.fills).toEqual([{ type: 'solid', color: '#cce' }]);
    expect(area?.stroke).toBeUndefined();
    expect(stroke?.fills).toEqual([]);
    expect(stroke?.stroke?.align).toBe('center');
    expect(stroke?.stroke?.width).toBe(2);
    expect(stroke?.stroke?.paints).toEqual([{ type: 'solid', color: '#00f' }]);
  });

  it('draws only the area with `fill`, and only the line with `stroke`', () => {
    const fillOnly = run(root(line({ stroke: undefined })));
    expect(fillOnly.group.children.map((n) => n.name)).toEqual(['area']);
    const strokeOnly = run(root(line({ fill: undefined })));
    expect(strokeOnly.group.children.map((n) => n.name)).toEqual(['line']);
    const neither = run(root(line({ fill: 'none', stroke: undefined })));
    expect(neither.group.children).toEqual([]);
  });

  it('keeps the stroke centered whatever `align` says, and its cap, join and dash', () => {
    const { stroke } = run(
      root(
        line({
          stroke: {
            color: '#00f',
            align: 'inside',
            cap: 'round',
            join: 'bevel',
            dash: [4, 2],
          },
        }),
      ),
    );
    expect(stroke?.stroke).toMatchObject({
      align: 'center',
      cap: 'round',
      join: 'bevel',
      dash: [4, 2],
    });
  });

  it('puts the shadow on the line, or on the area when there is no line', () => {
    const shadow = { color: '#0003', x: 0, y: 2, blur: 4 };
    const both = run(root(line({ shadow })));
    expect(both.stroke?.effects).toHaveLength(1);
    expect(both.area?.effects).toEqual([]);
    const areaOnly = run(root(line({ shadow, stroke: undefined })));
    expect(areaOnly.area?.effects).toHaveLength(1);
  });

  it('carries the common properties on the group', () => {
    const { group } = run(root(line({ name: 'Sales', opacity: 0.5, rotation: 10 })));
    expect(group.name).toBe('Sales');
    expect(group.opacity).toBe(0.5);
    expect(group.rotation).toBe(10);
  });

  it('draws a gradient fill over the node box', () => {
    const gradient = {
      type: 'linear',
      angle: 90,
      stops: [
        { offset: 0, color: '#fff' },
        { offset: 1, color: '#000' },
      ],
    };
    const { area } = run(root(line({ fill: gradient })));
    expect(area?.fills[0]?.type).toBe('linear');
  });

  it('takes `width` and `height` as `fill` by default', () => {
    const { group } = run(root(line({ width: undefined, height: undefined })));
    expect(group.width).toBe(200);
    expect(group.height).toBe(100);
  });
});

describe('polyline: the points from the rows (decisions 8 to 10)', () => {
  it('uses the row index as `x` when there is no `x`', () => {
    const { stroke } = run(root(line({ x: undefined })));
    expect(stroke?.d).toBe('M0 50 L50 0 L100 25');
  });

  it('reads `$index` in `x` and in `y`', () => {
    const { stroke } = run(
      root(line({ x: { $mul: [{ $field: '$index' }, 2] }, y: { $field: '$index' } })),
    );
    expect(stroke?.d).toBe('M0 50 L50 25 L100 0');
  });

  it('lets a column shadow a type field of the same name, and reads the other type fields', () => {
    const template = root(
      line({ y: { $mul: [{ $field: 'sales' }, { $field: 'scale' }] } }),
    );
    const { stroke } = run(template, { rows: ROWS, sales: 999, scale: 2 });
    expect(stroke?.d).toBe('M0 50 L50 0 L100 25');
  });

  it('reads the pinned bounds from the instance scope (the type fields)', () => {
    const template = root(line({ yMax: { $field: 'top' }, xMin: -2 }));
    const { stroke } = run(template, { rows: ROWS, top: 20 });
    expect(stroke?.d).toBe('M50 50 L75 25 L100 37.5');
  });

  it('falls back to the data bound, with no warning, when a bound has no value', () => {
    const template = root(line({ yMax: { $field: 'top' } }));
    const { stroke, warnings } = run(template, { rows: ROWS, top: null });
    expect(stroke?.d).toBe('M0 50 L50 0 L100 25');
    expect(warnings).toEqual([]);
  });

  it('accepts numbers written as text, and follows the order of the table', () => {
    const rows = [
      { day: '2', sales: '5' },
      { day: '0', sales: '0' },
      { day: '1', sales: '10' },
    ];
    const { stroke } = run(root(line()), { rows });
    expect(stroke?.d).toBe('M100 25 L0 50 L50 0');
  });

  it('breaks the line at an empty cell and at text that is not a number, with no warning', () => {
    const rows = [
      { day: 0, sales: 0 },
      { day: 1, sales: 10 },
      { day: 2, sales: null },
      { day: 3, sales: 'n/a' },
      { day: 4, sales: 4 },
      { day: 5, sales: 8 },
      { day: 6 },
      { day: '', sales: 3 },
    ];
    const { stroke, warnings } = run(root(line({ fill: undefined })), { rows });
    expect(stroke?.d).toBe('M0 50 L20 0 M80 30 L100 10');
    expect(warnings).toEqual([]);
  });

  it('draws nothing for a table with fewer than 2 valid points, with no warning', () => {
    for (const rows of [[], [{ day: 0, sales: 3 }], null]) {
      const { group, warnings } = run(root(line()), { rows });
      expect(group.children).toEqual([]);
      expect(warnings).toEqual([]);
    }
  });

  it('redraws when a row changes', () => {
    const before = run(root(line())).stroke?.d;
    const rows = [
      { day: 0, sales: 0 },
      { day: 1, sales: 2 },
      { day: 2, sales: 5 },
    ];
    const after = run(root(line()), { rows }).stroke?.d;
    expect(after).not.toBe(before);
    expect(after).toBe('M0 50 L50 30 L100 0');
  });

  it('mirrors the drawing in `rtl` only with `mirror`', () => {
    const mirrored = run(root(line({ mirror: true }), { direction: 'rtl' }));
    expect(mirrored.stroke?.d).toBe('M100 50 L50 0 L0 25');
    const ltr = run(root(line({ mirror: true })));
    expect(ltr.stroke?.d).toBe('M0 50 L50 0 L100 25');
    const unmirrored = run(root(line(), { direction: 'rtl' }));
    expect(unmirrored.stroke?.d).toBe('M0 50 L50 0 L100 25');
  });
});

describe('polyline: warnings', () => {
  it('refuses a `hug` or intrinsic size that comes from an expression: invalid value, drawn as `fill`', () => {
    for (const size of ['hug', 'min-content', 'max-content']) {
      const template = root(line({ height: { $field: 'size' } }));
      const drawn = run(template, { rows: ROWS, size });
      expect(drawn.warnings).toEqual([`invalid value in height: ${size}`]);
      expect(drawn.group.height).toBe(100);
      expect(drawn.stroke?.d).toBe('M0 100 L50 0 L100 50');
    }
  });

  it('warns `field not provided` when the table is not in the values, and never for an empty table or cell', () => {
    expect(run(root(line()), {}).warnings).toEqual(['field not provided: rows']);
    expect(run(root(line()), { rows: null }).warnings).toEqual([]);
    expect(run(root(line()), { rows: [] }).warnings).toEqual([]);
    expect(run(root(line()), { rows: [{ day: 0 }, { day: 1 }] }).warnings).toEqual([]);
  });

  it('does not read the columns as type fields: no `field not provided` for `day` or `sales`', () => {
    expect(run(root(line())).warnings).toEqual([]);
    expect(run(root(line()), {}).warnings).not.toContain('field not provided: sales');
  });

  it('draws `linear` with a warning when `curve` is an expression that does not give `linear`', () => {
    const template = root(line({ curve: { $field: 'shape' } }));
    const odd = run(template, { rows: ROWS, shape: 'step' });
    expect(odd.warnings).toEqual(['invalid value in curve: step']);
    expect(odd.stroke?.d).toBe('M0 50 L50 0 L100 25');
    expect(run(template, { rows: ROWS, shape: 'linear' }).warnings).toEqual([]);
    expect(run(template, { rows: ROWS, shape: null }).warnings).toEqual([]);
  });

  it('draws `smooth` from an expression, with no warning', () => {
    const template = root(line({ curve: { $field: 'shape' } }));
    const smooth = run(template, { rows: ROWS, shape: 'smooth' });
    expect(smooth.warnings).toEqual([]);
    expect(smooth.stroke?.d).toMatch(/^M0 50 C/);
  });
});

describe('polyline: curve smooth (decision 12)', () => {
  const SERIES = [p(0, 0), p(10, 40), p(20, 90), p(30, 30), p(40, 30)];

  it('polylineGeometry: `smooth` curves the line and the area follows the same curve', () => {
    const g = polylineGeometry(SERIES, NO_BOUNDS, 40, 90, { curve: 'smooth' });
    expect(g.line).toMatch(/^M0 90 C/);
    expect(g.line).not.toContain('L');
    expect(g.area.startsWith(g.line)).toBe(true);
    expect(g.area.endsWith('L40 90 L0 90 Z')).toBe(true);
  });

  it('polylineGeometry: `linear` and no curve are the same straight segments', () => {
    const none = polylineGeometry(SERIES, NO_BOUNDS, 40, 90);
    expect(polylineGeometry(SERIES, NO_BOUNDS, 40, 90, { curve: 'linear' })).toEqual(
      none,
    );
    expect(none.line).not.toContain('C');
  });

  it('polylineGeometry: a smooth run draws each run apart and breaks at a gap', () => {
    const g = polylineGeometry(
      [p(0, 0), p(1, 5), p(2, 3), undefined, p(4, 9), p(5, 2), p(6, 7)],
      NO_BOUNDS,
      60,
      9,
      { curve: 'smooth' },
    );
    expect(g.line.match(/M/g)).toHaveLength(2);
    expect(g.line).toContain('C');
  });

  it('polylineGeometry: mirrors a smooth curve (x flipped, the curve kept)', () => {
    const plain = polylineGeometry(SERIES, NO_BOUNDS, 40, 90, { curve: 'smooth' });
    const mirrored = polylineGeometry(SERIES, NO_BOUNDS, 40, 90, {
      curve: 'smooth',
      mirror: true,
    });
    expect(mirrored.line).toMatch(/^M40 90 C/);
    expect(mirrored.line).not.toBe(plain.line);
    expect(mirrored.line).not.toContain('L');
  });

  it('draws the smooth line and area in the scene from a literal `curve`', () => {
    const template = root(line({ curve: 'smooth', fill: '#2563EB40' }));
    const out = run(template, { rows: ROWS });
    expect(out.warnings).toEqual([]);
    expect(out.stroke?.d).toMatch(/^M0 50 C/);
    expect(out.area?.d.startsWith(out.stroke?.d as string)).toBe(true);
  });

  it('warns `invalid value in curve: <value>` from an expression and falls back to linear', () => {
    const template = root(line({ curve: { $field: 'shape' } }));
    const odd = run(template, { rows: ROWS, shape: 'step' });
    expect(odd.warnings).toEqual(['invalid value in curve: step']);
    expect(odd.stroke?.d).toBe('M0 50 L50 0 L100 25');
  });
});

describe('polylinePointsOf and dataRangeOf (stage #4134, the reading shared with the expansion)', () => {
  const rows = [
    { day: 0, value: 4 },
    { day: 1, value: null },
    { day: 2, value: 8 },
  ];

  it('reads one point per row, a gap where x or y gives no number', () => {
    const points = polylinePointsOf(
      { field: 'rows', x: { $field: 'day' }, y: { $field: 'value' } },
      { rows },
    );
    expect(points).toEqual([p(0, 4), undefined, p(2, 8)]);
  });

  it('x is the row’s index without `x`, and a column shadows a type field', () => {
    const points = polylinePointsOf(
      { field: 'rows', y: { $mul: [{ $field: 'value' }, { $field: 'k' }] } },
      { rows, value: 100, k: 2 },
    );
    expect(points).toEqual([p(0, 8), undefined, p(2, 16)]);
  });

  it('reads no point from a field that is not a table', () => {
    expect(polylinePointsOf({ field: 'nope', y: 1 }, {})).toEqual([]);
  });

  it('the data range is the minimum and maximum of every valid point of every list', () => {
    expect(
      dataRangeOf([[p(0, 0), undefined, p(2, 10)], [p(1, 50), p(3, 100)], []]),
    ).toEqual({ xMin: 0, xMax: 3, yMin: 0, yMax: 100 });
  });

  it('has no data range without a valid point', () => {
    expect(dataRangeOf([])).toBeUndefined();
    expect(dataRangeOf([[], [undefined]])).toBeUndefined();
  });
});
