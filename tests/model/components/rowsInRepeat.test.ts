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
