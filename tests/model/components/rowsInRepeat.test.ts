// `$join` and the runs table inside a `repeat` (stage #4134, A1): they read the sub-table of the current row (innermost
// row first, then an enclosing row, then a top-level `table` field), shadowing, the empty table and the total cap.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  type Box,
} from '../../../src/model/components/instantiate';
import { parseComponent } from '../../../src/model/components/parseComponent';
import { REPEAT_TOTAL_LIMIT, expandRepeats } from '../../../src/model/components/repeat';
import type { FrameNode, SceneNode } from '../../../src/model/components/scene';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const FONT = { size: 10, lineHeight: 12 };

function component(template: Raw): ComponentFile {
  const parsed = parseComponent({
    format: 'mapping-component',
    formatVersion: 4,
    id: 'rows',
    name: 'Rows',
    size: { width: 400, height: 200 },
    template: {
      type: 'frame',
      layout: { type: 'column', gap: 4 },
      children: [template],
    },
  });
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.component;
}

const BOX: Box = { x: 0, y: 0, width: 400, height: 200 };

function draw(c: ComponentFile, values: FieldValues) {
  return instantiate(c, values, BOX, { measure: approximateMeasurer });
}

function texts(root: FrameNode): string[] {
  const out: string[] = [];
  const visit = (node: SceneNode): void => {
    if (node.type === 'text') out.push(node.text);
    if (node.type === 'frame') for (const child of node.children) visit(child);
  };
  visit(root);
  return out;
}

const GROUPS = [
  {
    name: 'Color',
    options: [{ value: 'Black' }, { value: 'White' }],
  },
  {
    name: 'Size',
    options: [{ value: 'S' }, { value: 'M' }],
  },
];

const joined = (extra: Raw = {}): Raw => ({
  $join: {
    field: 'options',
    template: { $field: 'value' },
    separator: ', ',
    ...extra,
  },
});

const repeatOver = (children: Raw[], field = 'groups'): Raw => ({
  type: 'repeat',
  field,
  template: { type: 'frame', children },
});

describe('$join inside a repeat reads the current row’s sub-table', () => {
  it('joins the options of each group, one text per row', () => {
    const c = component(
      repeatOver([
        {
          type: 'text',
          font: FONT,
          text: { $concat: [{ $field: 'name' }, ': ', joined()] },
        },
      ]),
    );
    expect(texts(draw(c, { groups: GROUPS }).root)).toEqual([
      'Color: Black, White',
      'Size: S, M',
    ]);
  });

  it('an inner column shadows an outer column and a type field; the outer column is still read', () => {
    const c = component({
      type: 'frame',
      children: [
        {
          type: 'repeat',
          field: 'groups',
          template: {
            type: 'frame',
            children: [
              {
                type: 'text',
                font: FONT,
                text: {
                  $join: {
                    field: 'options',
                    separator: ' ',
                    template: {
                      $concat: [
                        { $field: 'name' },
                        '/',
                        { $field: 'value' },
                        '#',
                        { $field: '$index' },
                      ],
                    },
                  },
                },
              },
            ],
          },
        },
      ],
    });
    const values: FieldValues = {
      value: 'type-value',
      groups: [
        { name: 'A', value: 'outer-A', options: [{ value: 'x' }, { value: 'y' }] },
        { name: 'B', value: 'outer-B', options: [{ value: 'z' }] },
      ],
    };
    expect(texts(draw(c, values).root)).toEqual(['A/x#0 A/y#1', 'B/z#0']);
  });

  it('reads a top-level table in every row', () => {
    const c = component(
      repeatOver([
        {
          type: 'text',
          font: FONT,
          text: {
            $concat: [
              { $field: 'name' },
              ': ',
              { $join: { field: 'all', template: { $field: 'value' }, separator: '+' } },
            ],
          },
        },
      ]),
    );
    const values: FieldValues = {
      groups: GROUPS.map(({ name }) => ({ name })),
      all: [{ value: 'a' }, { value: 'b' }],
    };
    expect(texts(draw(c, values).root)).toEqual(['Color: a+b', 'Size: a+b']);
  });

  it('an empty sub-table gives no value (the default applies)', () => {
    const c = component(
      repeatOver([
        {
          type: 'text',
          font: FONT,
          text: { $join: { ...joined().$join, template: { $field: 'value' } } },
        },
      ]),
    );
    const values: FieldValues = {
      groups: [
        { name: 'Color', options: [] },
        { name: 'Size', options: [{ value: 'S' }] },
      ],
    };
    expect(texts(draw(c, values).root).filter((t) => t !== '')).toEqual(['S']);
  });
});

describe('a runs table inside a repeat reads the current row’s sub-table', () => {
  const runs = (extra: Raw = {}): Raw => ({
    type: 'text',
    font: FONT,
    runs: [
      { text: { $field: 'name' } },
      {
        field: 'options',
        template: {
          text: { $concat: [{ $field: 'name' }, ':', { $field: 'value' }, ';'] },
        },
      },
    ],
    ...extra,
  });

  it('draws one run per option of that row only, the outer column still read', () => {
    const c = component(repeatOver([runs()]));
    expect(texts(draw(c, { groups: GROUPS }).root)).toEqual([
      'ColorColor:Black;Color:White;',
      'SizeSize:S;Size:M;',
    ]);
  });

  it('an inner column shadows an outer one of the same name and a type field', () => {
    const c = component(repeatOver([runs()]));
    const values: FieldValues = {
      value: 'type',
      groups: [{ name: 'A', value: 'outer', options: [{ value: 'in' }] }],
    };
    expect(texts(draw(c, values).root)).toEqual(['AA:in;']);
  });

  it('reads a top-level table in every row', () => {
    const c = component(
      repeatOver([
        {
          type: 'text',
          font: FONT,
          runs: [
            { field: 'all', template: { text: { $field: 'value' } } },
            { text: { $field: 'name' } },
          ],
        },
      ]),
    );
    const values: FieldValues = {
      groups: [{ name: 'X' }, { name: 'Y' }],
      all: [{ value: 'a' }, { value: 'b' }],
    };
    expect(texts(draw(c, values).root)).toEqual(['abX', 'abY']);
  });

  it('an empty sub-table gives no run', () => {
    const c = component(repeatOver([runs()]));
    const values: FieldValues = { groups: [{ name: 'A', options: [] }] };
    expect(texts(draw(c, values).root)).toEqual(['A']);
  });

  it('a run can hold a $join over the sub-table of its own row', () => {
    const c = component(
      repeatOver([
        {
          type: 'text',
          font: FONT,
          runs: [
            {
              field: 'options',
              template: {
                text: {
                  $concat: [
                    { $field: 'label' },
                    '=',
                    {
                      $join: {
                        field: 'sizes',
                        template: { $concat: [{ $field: 'name' }, { $field: 'n' }] },
                        separator: ',',
                      },
                    },
                    ';',
                  ],
                },
              },
            },
          ],
        },
      ]),
    );
    const values: FieldValues = {
      groups: [
        {
          name: 'G',
          options: [{ label: 'a', sizes: [{ n: '1' }, { n: '2' }] }],
        },
      ],
    };
    expect(texts(draw(c, values).root)).toEqual(['a=G1,G2;']);
  });
});

describe('the runs of runs tables count toward the total cap', () => {
  it('3 rows × 700 runs warn once with the text node name', () => {
    const options = Array.from({ length: 700 }, (_, i) => ({ value: `v${i}` }));
    const c = component(
      repeatOver([
        {
          type: 'text',
          name: 'chips',
          font: FONT,
          runs: [{ field: 'options', template: { text: { $field: 'value' } } }],
        },
      ]),
    );
    const groups = [1, 2, 3].map((n) => ({ name: `g${n}`, options }));
    const expanded = expandRepeats(c, { groups });
    const warnings = expanded.warnings.filter((w) => w.includes('2000'));
    expect(warnings).toEqual([
      `repeats limited to ${REPEAT_TOTAL_LIMIT} rows in all: chips`,
    ]);
  });
});

describe('what stays refused inside a row', () => {
  const errors = (template: Raw): string[] => {
    const parsed = parseComponent({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'r',
      name: 'R',
      size: { width: 10, height: 10 },
      template: { type: 'frame', children: [repeatOver([template])] },
    });
    return parsed.ok ? [] : parsed.errors;
  };

  it('a $join inside another $join’s template', () => {
    const found = errors({
      type: 'text',
      font: FONT,
      text: joined({ template: joined() }),
    });
    expect(found.some((e) => e.endsWith('$join cannot be nested'))).toBe(true);
  });

  it('a $join in a polyline’s x', () => {
    const found = errors({ type: 'polyline', field: 'options', x: joined(), y: 'value' });
    expect(found.some((e) => e.endsWith('$join is not allowed inside a polyline'))).toBe(
      true,
    );
  });

  it('accepts both a $join and a runs table', () => {
    expect(
      errors({
        type: 'text',
        font: FONT,
        runs: [{ field: 'options', template: { text: joined() } }],
      }).filter((e) => !e.includes('cannot be nested')),
    ).toEqual([]);
  });
});

// A `polyline` inside a `repeat` (stage #4134, A2): it draws the current row's sub-table; `range: "shared"` puts the
// series of one `repeat` on one scale.
describe('a polyline inside a repeat reads the current row’s sub-table', () => {
  const SERIES = [
    {
      name: 'Low',
      color: '#f00',
      points: [
        { day: 0, value: 0 },
        { day: 1, value: 5 },
        { day: 2, value: 10 },
      ],
    },
    {
      name: 'High',
      color: '#00f',
      points: [
        { day: 0, value: 50 },
        { day: 1, value: 75 },
        { day: 2, value: 100 },
      ],
    },
  ];

  const chart = (extra: Raw = {}): Raw => ({
    type: 'polyline',
    field: 'points',
    x: { $field: 'day' },
    y: { $field: 'value' },
    width: 100,
    height: 100,
    stroke: { color: { $field: 'color' }, width: 1 },
    ...extra,
  });

  const seriesRepeat = (line: Raw, extra: Raw = {}): Raw => ({
    type: 'repeat',
    field: 'series',
    template: { type: 'frame', children: [line] },
    ...extra,
  });

  /** The `d` of every line path, in drawing order. */
  function lines(root: FrameNode): string[] {
    const out: string[] = [];
    const visit = (node: SceneNode): void => {
      if (node.type === 'path' && node.id.endsWith('/line')) out.push(node.d);
      if (node.type === 'frame' || node.type === 'group')
        for (const child of node.children) visit(child);
    };
    visit(root);
    return out;
  }

  it('draws one line per series, each with its own range by default and with "own"', () => {
    for (const range of [{}, { range: 'own' }]) {
      const out = lines(
        draw(component(seriesRepeat(chart(range))), { series: SERIES }).root,
      );
      expect(out).toEqual(['M0 100 L50 50 L100 0', 'M0 100 L50 50 L100 0']);
    }
  });

  it('"shared" maps every series through the min and max of all of them', () => {
    const out = lines(
      draw(component(seriesRepeat(chart({ range: 'shared' }))), { series: SERIES }).root,
    );
    expect(out).toEqual(['M0 100 L50 95 L100 90', 'M0 50 L50 25 L100 0']);
  });

  it('a declared bound stays and only the other three are filled', () => {
    const out = lines(
      draw(component(seriesRepeat(chart({ range: 'shared', yMin: 50 }))), {
        series: SERIES,
      }).root,
    );
    // yMin 50 (declared), yMax 100 (shared): the low series falls below the box.
    expect(out[1]).toBe('M0 100 L50 50 L100 0');
    expect(out[0]).toBe('M0 200 L50 190 L100 180');
  });

  it('the expansion writes the literal bounds into each row’s copy', () => {
    const expanded = expandRepeats(component(seriesRepeat(chart({ range: 'shared' }))), {
      series: SERIES,
    });
    const found: Raw[] = [];
    const visit = (node: Raw): void => {
      if (node.type === 'polyline') found.push(node);
      for (const child of (node.children ?? []) as Raw[]) visit(child);
    };
    visit(expanded.component.template as unknown as Raw);
    expect(found.map((n) => [n.xMin, n.xMax, n.yMin, n.yMax])).toEqual([
      [0, 2, 0, 100],
      [0, 2, 0, 100],
    ]);
  });

  it('a series with no valid point does not move the shared range', () => {
    const out = lines(
      draw(component(seriesRepeat(chart({ range: 'shared' }))), {
        series: [
          ...SERIES,
          { name: 'Gaps', color: '#0f0', points: [{ day: 0, value: null }] },
        ],
      }).root,
    );
    expect(out).toEqual(['M0 100 L50 95 L100 90', 'M0 50 L50 25 L100 0']);
  });

  it('nested twice, the shared range is per chart (the nearest repeat, in the current outer row)', () => {
    const inner = seriesRepeat(chart({ range: 'shared' }), { field: 'series' });
    const outer: Raw = {
      type: 'repeat',
      field: 'charts',
      template: { type: 'frame', children: [inner] },
    };
    const out = lines(
      draw(component(outer), {
        charts: [
          { name: 'A', series: SERIES },
          { name: 'B', series: [SERIES[0]!] },
        ],
      }).root,
    );
    expect(out).toEqual([
      'M0 100 L50 95 L100 90',
      'M0 50 L50 25 L100 0',
      // The second chart holds only the low series: its own range, not the first chart's.
      'M0 100 L50 50 L100 0',
    ]);
  });

  it('x and y read the inner row first; an outer column and the type fields still resolve; $index is the point’s', () => {
    const out = draw(
      component(
        seriesRepeat(
          chart({
            x: { $field: '$index' },
            // `value` is a column of the points AND a type field; `scale` is a type field; `bias` an outer column.
            y: { $mul: [{ $field: 'value' }, { $field: 'scale' }, { $field: 'bias' }] },
            stroke: { color: { $field: 'color' }, width: 1 },
          }),
        ),
      ),
      {
        value: 999,
        scale: 2,
        series: [
          {
            color: '#f00',
            bias: 1,
            points: [{ value: 0 }, { value: 5 }],
          },
          {
            color: '#00f',
            bias: 3,
            points: [{ value: 0 }, { value: 5 }],
          },
        ],
      },
    );
    // Both series map through their own range (0..10 and 0..30), so the shapes are equal; the stroke is the row's.
    expect(lines(out.root)).toEqual(['M0 100 L100 0', 'M0 100 L100 0']);
    const strokes: string[] = [];
    const visit = (node: SceneNode): void => {
      if (node.type === 'path' && node.id.endsWith('/line'))
        strokes.push(JSON.stringify(node.stroke?.paints ?? []));
      if (node.type === 'frame' || node.type === 'group') node.children.forEach(visit);
    };
    visit(out.root);
    expect(strokes).toHaveLength(2);
    expect(strokes[0]).not.toBe(strokes[1]);
  });

  it('x and y of a series that uses an outer max read the outer column per row', () => {
    const out = lines(
      draw(
        component(
          seriesRepeat(
            chart({
              range: 'own',
              stroke: { color: '#000', width: 1 },
              y: { $field: 'value' },
              yMax: { $field: 'max' },
              yMin: 0,
            }),
          ),
        ),
        {
          series: [
            {
              max: 10,
              points: [
                { day: 0, value: 0 },
                { day: 1, value: 10 },
              ],
            },
            {
              max: 20,
              points: [
                { day: 0, value: 0 },
                { day: 1, value: 10 },
              ],
            },
          ],
        },
      ).root,
    );
    expect(out).toEqual(['M0 100 L100 0', 'M0 100 L100 50']);
  });

  it('the polyline’s own table is the innermost row even when its field is a column of an outer row', () => {
    // Outer repeat over `series` (column `points`), inner repeat over `groups` (column `value`): the polyline reads
    // `points`, so `value` in `y` is the point's, never the group's.
    const inner: Raw = {
      type: 'repeat',
      field: 'groups',
      template: {
        type: 'frame',
        children: [chart({ stroke: { color: '#000', width: 1 } })],
      },
    };
    const outer: Raw = {
      type: 'repeat',
      field: 'series',
      template: { type: 'frame', children: [inner] },
    };
    const out = lines(
      draw(component(outer), {
        series: [
          {
            points: [
              { day: 0, value: 0 },
              { day: 1, value: 10 },
            ],
            groups: [{ value: 999 }],
          },
        ],
      }).root,
    );
    expect(out).toEqual(['M0 100 L100 0']);
  });

  it('the bounds of an inner chart with no valid point do not leak to the outer scale', () => {
    const inner = seriesRepeat(chart({ range: 'shared' }));
    const outer: Raw = {
      type: 'repeat',
      field: 'charts',
      template: { type: 'frame', children: [inner] },
    };
    const expanded = expandRepeats(component(outer), {
      charts: [{ series: [{ points: [{ day: 0, value: null }] }] }, { series: SERIES }],
    });
    const found: Raw[] = [];
    const visit = (node: Raw): void => {
      if (node.type === 'polyline') found.push(node);
      for (const child of (node.children ?? []) as Raw[]) visit(child);
    };
    visit(expanded.component.template as unknown as Raw);
    expect(found[0]!.yMax).toBeUndefined();
    expect(found.every((n) => n.range === 'own')).toBe(true);
  });

  it('a negative gap equal to the row height overlays the series in one box', () => {
    const out = draw(component(seriesRepeat(chart({ range: 'shared' }), { gap: -100 })), {
      series: SERIES,
    });
    const ys: number[] = [];
    const visit = (node: SceneNode): void => {
      if (node.type === 'frame' && node.children.some((c) => c.type === 'group'))
        ys.push(node.transform[5]);
      if (node.type === 'frame') node.children.forEach(visit);
    };
    visit(out.root);
    expect(ys).toHaveLength(2);
    expect(ys[0]).toBe(ys[1]);
  });

  it('"shared" outside a repeat draws as "own"', () => {
    const top = lines(
      draw(
        component({
          ...chart({ range: 'shared', stroke: { color: '#000', width: 1 } }),
          field: 'points',
        }),
        { points: SERIES[1]!.points },
      ).root,
    );
    expect(top).toEqual(['M0 100 L50 50 L100 0']);
  });
});

describe('the parser around a polyline in a row', () => {
  const parse = (template: Raw) =>
    parseComponent({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'p',
      name: 'P',
      size: { width: 10, height: 10 },
      template: { type: 'frame', children: [template] },
    });
  const row = (children: Raw[]): Raw => ({
    type: 'repeat',
    field: 'series',
    template: { type: 'frame', children },
  });
  const line: Raw = { type: 'polyline', field: 'points', y: { $field: 'value' } };

  it('accepts a polyline at every level and refuses a slot', () => {
    const nested = row([row([line])]);
    expect(parse(nested).ok).toBe(true);
    const refused = parse(row([{ type: 'slot' }]));
    expect(refused.ok).toBe(false);
  });

  it('range both and range by expression are expected one of: own, shared', () => {
    for (const range of ['both', { $field: 'mode' }]) {
      const parsed = parse(row([{ ...line, range }]));
      expect(parsed.ok).toBe(false);
      if (!parsed.ok)
        expect(
          parsed.errors.some((e) => e.endsWith('range: expected one of: own, shared')),
        ).toBe(true);
    }
  });
});
