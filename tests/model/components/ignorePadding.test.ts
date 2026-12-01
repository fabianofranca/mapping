// `ignorePadding` (component formatVersion 4, stage #3131, FB5, decision 11): a child of a `row`/`column`
// reaches the parent's edge on the sides it lists while it stays in the flow and in the `hug`.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
  type InstantiateOptions,
} from '../../../src/model/components/instantiate';
import { absoluteBoxes, walk } from '../../../src/model/components/scene';

type Json = Record<string, unknown>;
type Side = 'start' | 'end' | 'top' | 'bottom';

const BOX = { x: 0, y: 0, width: 200, height: 120 };
const TOO_BIG = 'content larger than the box: card';

function file(template: Json, size = { width: BOX.width, height: BOX.height }): Json {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: 4,
    id: 'c',
    name: 'C',
    size,
    template,
  };
}

const rect = (name: string, w: unknown, h: unknown, extra: Json = {}): Json => ({
  type: 'rect',
  name,
  width: w,
  height: h,
  ...extra,
});

const ignoring = (...sides: Side[]): Json => ({ ignorePadding: sides });

function card(layout: Json, children: Json[], extra: Json = {}): Json {
  return {
    type: 'frame',
    name: 'card',
    width: 'fill',
    height: 'fill',
    layout,
    children,
    ...extra,
  };
}

function build(template: Json, box = BOX, options: Partial<InstantiateOptions> = {}) {
  return instantiate(file(template, box) as never, {}, box, {
    measure: approximateMeasurer,
    ...options,
  });
}

/** The `[x, y, width, height]` of every node, relative to the root, by name. */
function boxesOf(
  template: Json,
  box = BOX,
  options: Partial<InstantiateOptions> = {},
): Record<string, number[]> {
  const result = build(template, box, options);
  const boxes = absoluteBoxes(result.root);
  const out: Record<string, number[]> = {};
  for (const node of walk(result.root)) {
    const b = boxes.get(node.id);
    if (b) out[node.name] = [b.x, b.y, b.width, b.height];
  }
  return out;
}

function hug(template: Json, width: number | null, height: number | null = null) {
  const { width: w, height: h } = measureComponent(
    file(template) as never,
    {},
    { width, height },
    { measure: approximateMeasurer },
  );
  return { width: w, height: h };
}

const COLUMN = { type: 'column', padding: 16, gap: 8 };
const ROW = { type: 'row', padding: 16, gap: 4 };

describe('the full-bleed header of decision 11', () => {
  const header = (extra: Json = {}) =>
    rect('header', 'fill', 40, { ...ignoring('start', 'end', 'top'), ...extra });
  const body = rect('body', 'fill', 20);
  const template = (extra: Json = {}) => card(COLUMN, [header(extra), body]);

  it('draws the header flush with the top and both sides, the body keeps the padding', () => {
    const boxes = boxesOf(template(), { x: 0, y: 0, width: 200, height: 84 });
    expect(boxes.header).toEqual([0, 0, 200, 40]);
    expect(boxes.body).toEqual([16, 48, 168, 20]);
  });

  it('the card hug height is header + gap + text + 16', () => {
    expect(hug(template({}), 200).height).toBe(40 + 8 + 20 + 16);
  });

  it('without the key the header stays inside the padding and the hug counts the top padding', () => {
    const plain = card(COLUMN, [rect('header', 'fill', 40), body]);
    expect(boxesOf(plain, { x: 0, y: 0, width: 200, height: 100 }).header).toEqual([
      16, 16, 168, 40,
    ]);
    expect(hug(plain, 200).height).toBe(16 + 40 + 8 + 20 + 16);
  });

  it('ignoring the bottom as well takes the last padding off the hug', () => {
    const both = card(COLUMN, [
      rect('header', 'fill', 40, ignoring('start', 'end', 'top')),
      rect('footer', 'fill', 20, ignoring('start', 'end', 'bottom')),
    ]);
    expect(hug(both, 200).height).toBe(40 + 8 + 20);
    const boxes = boxesOf(both, { x: 0, y: 0, width: 200, height: 68 });
    expect(boxes.footer).toEqual([0, 48, 200, 20]);
  });

  it('a column header with a fixed height stays in the flow: the gap, the fill share and the hug count it', () => {
    const grow = card(COLUMN, [header(), rect('rest', 'fill', 'fill')]);
    const boxes = boxesOf(grow, { x: 0, y: 0, width: 200, height: 100 });
    expect(boxes.header).toEqual([0, 0, 200, 40]);
    // content: 100 - 0 (top ignored) - 16 = 84; the rest = 84 - 40 - 8.
    expect(boxes.rest).toEqual([16, 48, 168, 36]);
  });
});

describe('the cross axis', () => {
  const fixed = (extra: Json, align: string) =>
    card({ ...COLUMN, align }, [rect('kid', 50, 20, extra)]);

  it('align start at the edge on the ignored side', () => {
    expect(boxesOf(fixed(ignoring('start'), 'start')).kid).toEqual([0, 16, 50, 20]);
  });

  it('align end at the edge on the ignored side', () => {
    expect(boxesOf(fixed(ignoring('end'), 'end')).kid).toEqual([150, 16, 50, 20]);
  });

  it('the other side keeps the padding', () => {
    expect(boxesOf(fixed(ignoring('end'), 'start')).kid).toEqual([16, 16, 50, 20]);
    expect(boxesOf(fixed(ignoring('start'), 'end')).kid).toEqual([134, 16, 50, 20]);
  });

  it('align center centers in the area that reaches the edge', () => {
    // the area is [0, 184]: (184 - 50) / 2; without the key it is [16, 184] and the kid sits at 75.
    expect(boxesOf(fixed(ignoring('start'), 'center')).kid?.[0]).toBe(67);
    expect(boxesOf(fixed({}, 'center')).kid?.[0]).toBe(75);
  });

  it('stretch and fill grow by the ignored padding', () => {
    const stretched = card({ ...COLUMN, align: 'stretch' }, [
      {
        type: 'frame',
        name: 'kid',
        width: 'hug',
        height: 20,
        children: [rect('inner', 10, 10)],
        ...ignoring('start', 'end'),
      },
    ]);
    expect(boxesOf(stretched).kid).toEqual([0, 16, 200, 20]);
    const filled = card(COLUMN, [rect('kid', 'fill', 20, ignoring('end'))]);
    expect(boxesOf(filled).kid).toEqual([16, 16, 184, 20]);
  });

  it('a row: top and bottom are the cross sides', () => {
    const row = card({ ...ROW, align: 'stretch' }, [
      rect('kid', 40, 'fill', ignoring('top', 'bottom')),
    ]);
    expect(boxesOf(row).kid).toEqual([16, 0, 40, 120]);
  });

  it('the frame cross hug is the largest of the child size plus the paddings it does not ignore', () => {
    const wide = rect('wide', 100, 20, ignoring('start', 'end'));
    const narrow = rect('narrow', 60, 20);
    expect(hug(card(COLUMN, [wide, narrow], { width: 'hug' }), null).width).toBe(
      Math.max(100 + 0, 60 + 32),
    );
    const half = rect('half', 100, 20, ignoring('start'));
    expect(hug(card(COLUMN, [half, narrow], { width: 'hug' }), null).width).toBe(
      Math.max(100 + 16, 60 + 32),
    );
  });

  it('a hug frame draws its widest ignoring child flush with both sides', () => {
    const template = card(
      COLUMN,
      [rect('wide', 100, 20, ignoring('start', 'end')), rect('narrow', 60, 20)],
      { width: 'hug' },
    );
    const { width } = hug(template, null);
    const boxes = boxesOf(template, { x: 0, y: 0, width, height: 120 });
    expect(boxes.wide?.slice(0, 1)).toEqual([0]);
    expect(boxes.narrow?.slice(0, 1)).toEqual([16]);
  });
});

describe('the main axis', () => {
  const kids = (first: Json = {}, middle: Json = {}, last: Json = {}): Json[] => [
    rect('a', 30, 20, first),
    rect('b', 30, 20, middle),
    rect('c', 30, 20, last),
  ];
  const xsOf = (template: Json, box = BOX, options: Partial<InstantiateOptions> = {}) => {
    const boxes = boxesOf(template, box, options);
    return [boxes.a?.[0], boxes.b?.[0], boxes.c?.[0]];
  };

  it('start on the first child of a row takes the left padding off', () => {
    expect(xsOf(card(ROW, kids(ignoring('start'))))).toEqual([0, 34, 68]);
  });

  it('end on the last child of a row takes the right padding off', () => {
    const justified = { ...ROW, justify: 'end' };
    expect(xsOf(card(justified, kids({}, {}, ignoring('end'))))).toEqual([
      200 - 30 * 3 - 8,
      200 - 30 * 2 - 4,
      200 - 30,
    ]);
  });

  it('top and bottom in a column work the same way', () => {
    const column = card({ ...COLUMN, justify: 'end' }, [
      rect('a', 40, 20),
      rect('b', 40, 20, ignoring('bottom')),
    ]);
    const boxes = boxesOf(column);
    expect(boxes.b).toEqual([16, 100, 40, 20]);
    expect(boxes.a).toEqual([16, 72, 40, 20]);
  });

  it('the first child that reaches the edge also takes the padding off the hug', () => {
    expect(hug(card(ROW, kids(ignoring('start')), { width: 'hug' }), null).width).toBe(
      30 * 3 + 4 * 2 + 16,
    );
    expect(
      hug(card(ROW, kids(ignoring('start'), {}, ignoring('end')), { width: 'hug' }), null)
        .width,
    ).toBe(30 * 3 + 4 * 2);
  });

  it('a single child that is the first and the last takes both off', () => {
    const only = card(ROW, [rect('a', 30, 20, ignoring('start', 'end'))], {
      width: 'hug',
    });
    expect(hug(only, null).width).toBe(30);
  });

  it('a fill child at the end grows by the padding it ignores', () => {
    const fill = card(ROW, [rect('a', 30, 20), rect('b', 'fill', 20, ignoring('end'))]);
    expect(boxesOf(fill).b).toEqual([50, 16, 150, 20]);
  });

  it('a middle child with start has no effect', () => {
    const plain = boxesOf(card(ROW, kids()));
    const middle = boxesOf(card(ROW, kids({}, ignoring('start', 'end'))));
    expect(middle).toEqual(plain);
  });

  it('a first child with end (not at that end) has no effect on the main axis', () => {
    expect(boxesOf(card(ROW, kids(ignoring('end'))))).toEqual(boxesOf(card(ROW, kids())));
  });

  it('start in rtl is the right side: the first child sits at the right edge', () => {
    const rtl = { direction: 'rtl' as const };
    expect(boxesOf(card(ROW, kids(ignoring('start'))), BOX, rtl).a).toEqual([
      170, 16, 30, 20,
    ]);
    expect(boxesOf(card(ROW, kids()), BOX, rtl).a).toEqual([154, 16, 30, 20]);
  });

  it('start of a column in rtl is the right side too (cross axis)', () => {
    const rtl = { direction: 'rtl' as const };
    const column = (extra: Json = {}) => card(COLUMN, [rect('kid', 50, 20, extra)]);
    // `align: start` in rtl sits on the right.
    expect(boxesOf(column(ignoring('start')), BOX, rtl).kid).toEqual([150, 16, 50, 20]);
    expect(boxesOf(column(), BOX, rtl).kid).toEqual([134, 16, 50, 20]);
  });

  it('reverse: the child at the edge is the one that counts', () => {
    const reversed = { ...ROW, reverse: true };
    // reverse puts the first child at the right: `end` on the first child frees the right padding.
    const first = boxesOf(card(reversed, kids(ignoring('end'))));
    expect(first.a).toEqual([170, 16, 30, 20]);
    // `start` on the last child (the one at the left edge) frees the left padding.
    const last = card(reversed, [
      rect('a', 30, 20),
      rect('b', 30, 20),
      rect('c', 'fill', 20, ignoring('start')),
    ]);
    expect(boxesOf(last).c).toEqual([0, 16, 116, 20]);
    // not at the edge: no effect.
    expect(boxesOf(card(reversed, kids(ignoring('start'))))).toEqual(
      boxesOf(card(reversed, kids())),
    );
  });
});

describe('the intrinsic width', () => {
  /** The card as a `max-content` child of a hug row: the row's width is the card's intrinsic one. */
  const inside = (layout: Json, children: Json[]): Json => ({
    type: 'frame',
    name: 'outer',
    width: 'hug',
    height: 'hug',
    layout: { type: 'row' },
    children: [card(layout, children, { width: 'max-content', height: 40 })],
  });

  it('a column max-content width is the widest child plus the paddings it does not ignore', () => {
    const column = inside(COLUMN, [
      rect('wide', 100, 20, ignoring('start', 'end')),
      rect('narrow', 60, 20),
    ]);
    expect(hug(column, null).width).toBe(Math.max(100, 60 + 32));
  });

  it('a column whose only child takes both paddings off is as wide as the child in hug, max-content and min-content', () => {
    for (const width of ['hug', 'max-content', 'min-content']) {
      const outer: Json = {
        type: 'frame',
        name: 'outer',
        width: 'hug',
        height: 'hug',
        layout: { type: 'row' },
        children: [
          card(COLUMN, [rect('narrow', 10, 20, ignoring('start', 'end'))], {
            width,
            height: 40,
          }),
        ],
      };
      expect(hug(outer, null).width, width).toBe(10);
    }
  });

  it('a row max-content width loses the padding the ends ignore', () => {
    const row = inside(ROW, [
      rect('a', 30, 20, ignoring('start')),
      rect('b', 30, 20, ignoring('end')),
    ]);
    expect(hug(row, null).width).toBe(30 + 4 + 30);
  });
});

describe('the intrinsic width of a wrapping row', () => {
  it('max-content sums a single line and loses the padding the ends ignore', () => {
    const outer: Json = {
      type: 'frame',
      name: 'outer',
      width: 'hug',
      height: 'hug',
      layout: { type: 'row' },
      children: [
        card(
          { ...ROW, wrap: 'wrap' },
          [rect('a', 30, 20, ignoring('start')), rect('b', 30, 20)],
          { width: 'max-content', height: 40 },
        ),
      ],
    };
    expect(hug(outer, null).width).toBe(30 + 4 + 30 + 16);
  });
});

describe('wrap', () => {
  const wrapped = (kidExtras: Json[], extra: Json = {}): Json =>
    card(
      {
        type: 'row',
        wrap: 'wrap',
        padding: 10,
        gap: 4,
        lineGap: 4,
        ...extra,
      },
      kidExtras.map((e, i) => rect(`k${i}`, 36, 20, e)),
      { width: 100, height: 'hug' },
    );
  const area = { x: 0, y: 0, width: 100, height: 120 };

  it('the first child of each line takes the start padding of that line off', () => {
    const boxes = boxesOf(wrapped([ignoring('start'), {}, ignoring('start')]), area);
    expect(boxes.k0).toEqual([0, 10, 36, 20]);
    expect(boxes.k1).toEqual([40, 10, 36, 20]);
    expect(boxes.k2).toEqual([0, 34, 36, 20]);
  });

  it('a child that is not first in its line has no effect', () => {
    const plain = boxesOf(wrapped([{}, {}, {}]), area);
    expect(boxesOf(wrapped([{}, ignoring('start'), {}]), area)).toEqual(plain);
  });

  it('the last child of a line takes the end padding of that line off', () => {
    const boxes = boxesOf(
      wrapped([{}, ignoring('end'), ignoring('end')], { justify: 'end' }),
      area,
    );
    // line 1: k0, k1 flush right (k1 ignores the right padding); line 2: k2 flush right.
    expect(boxes.k1).toEqual([64, 10, 36, 20]);
    expect(boxes.k0).toEqual([24, 10, 36, 20]);
    expect(boxes.k2).toEqual([64, 34, 36, 20]);
  });

  it('the cross sides have no effect with wrap', () => {
    const plain = boxesOf(wrapped([{}, {}, {}]), area);
    expect(boxesOf(wrapped([ignoring('top'), ignoring('bottom'), {}]), area)).toEqual(
      plain,
    );
  });
});

describe('baseline alignment', () => {
  const texts = (extra: Json = {}): Json[] => [
    { type: 'text', name: 'a', text: 'Hi', width: 'hug', height: 'hug' },
    { type: 'text', name: 'b', text: 'Hi', width: 'hug', height: 'hug', ...extra },
  ];
  const baseline = { type: 'row', padding: 10, gap: 4, align: 'baseline' };

  it('the cross sides have no effect: the baselines decide', () => {
    expect(boxesOf(card(baseline, texts(ignoring('top', 'bottom'))))).toEqual(
      boxesOf(card(baseline, texts())),
    );
  });

  it('the main sides still apply', () => {
    const plain = boxesOf(card(baseline, texts()));
    const bled = boxesOf(
      card(
        baseline,
        texts({}).map((t, i) => (i === 0 ? { ...t, ...ignoring('start') } : t)),
      ),
    );
    expect(bled.a?.[0]).toBe((plain.a?.[0] ?? 0) - 10);
  });
});

describe('a repeat', () => {
  const rowsOf = (n: number): Json[] =>
    Array.from({ length: n }, (_, i) => ({ k: `r${i}` }));
  const run = (template: Json, values: Json, box = BOX) => {
    const result = instantiate(file(template, box) as never, values as never, box, {
      measure: approximateMeasurer,
    });
    const boxes = absoluteBoxes(result.root);
    return [...walk(result.root)].map((node) => ({
      name: node.name,
      box: boxes.get(node.id),
    }));
  };

  it('the generated frame inherits it: the whole table ignores the parent padding', () => {
    const inherited = card(COLUMN, [
      {
        type: 'repeat',
        name: 'table',
        field: 'rows',
        direction: 'column',
        width: 'fill',
        height: 'hug',
        template: {
          type: 'frame',
          name: 'row',
          width: 'fill',
          height: 20,
          children: [],
        },
        ...ignoring('start', 'end'),
      },
    ]);
    const table = run(inherited, { rows: rowsOf(2) }).find((n) => n.name === 'table');
    expect(table?.box?.x).toBe(0);
    expect(table?.box?.width).toBe(200);
  });

  it('on the root of the template, each row ignores the repeat layout padding', () => {
    const rows = card(COLUMN, [
      {
        type: 'repeat',
        name: 'table',
        field: 'rows',
        layout: { type: 'column', padding: 8, gap: 2 },
        width: 'fill',
        height: 'hug',
        template: {
          type: 'frame',
          name: 'row',
          width: 'fill',
          height: 20,
          children: [],
          ...ignoring('start', 'end', 'top'),
        },
      },
    ]);
    const lines = run(rows, { rows: rowsOf(2) }).filter((n) => n.name === 'row');
    // the table box is the card's content (16 → 184); its own padding 8 is ignored by the rows.
    expect(lines.map((n) => [n.box?.x, n.box?.width])).toEqual([
      [16, 168],
      [16, 168],
    ]);
    expect(lines[0]?.box?.y).toBe(16);
  });
});

describe('no effect', () => {
  it('in a none parent', () => {
    const none = card({ type: 'none', padding: 16 }, [
      rect('kid', 50, 20, ignoring('start', 'end', 'top', 'bottom')),
    ]);
    const plain = card({ type: 'none', padding: 16 }, [rect('kid', 50, 20)]);
    expect(boxesOf(none)).toEqual(boxesOf(plain));
  });

  it('in a grid parent', () => {
    const grid = (extra: Json) =>
      card({ type: 'grid', columns: 2, padding: 16, gap: 4 }, [
        rect('kid', 'fill', 20, extra),
        rect('other', 'fill', 20),
      ]);
    expect(boxesOf(grid(ignoring('start', 'end', 'top', 'bottom')))).toEqual(
      boxesOf(grid({})),
    );
  });

  it('on an absolute child', () => {
    const absolute = (extra: Json) =>
      card(COLUMN, [
        rect('a', 'fill', 20),
        rect('abs', 40, 40, { position: 'absolute', ...extra }),
      ]);
    expect(boxesOf(absolute(ignoring('start', 'end', 'top', 'bottom')))).toEqual(
      boxesOf(absolute({})),
    );
  });

  it('a component without the key lays out exactly as before', () => {
    const template = card(COLUMN, [rect('a', 'fill', 40), rect('b', 60, 20)]);
    const boxes = boxesOf(template, { x: 0, y: 0, width: 200, height: 100 });
    expect(boxes.a).toEqual([16, 16, 168, 40]);
    expect(boxes.b).toEqual([16, 64, 60, 20]);
  });
});

describe('the fit check', () => {
  it('a child that reaches the edge raises no "content larger than the box"', () => {
    const wide = card(COLUMN, [rect('kid', 200, 40, ignoring('start', 'end', 'top'))]);
    const result = build(wide, { x: 0, y: 0, width: 200, height: 60 });
    expect(result.warnings).not.toContain(TOO_BIG);
    expect(result.warnings).toEqual([]);
  });

  it('the same child without the key warns', () => {
    const wide = card(COLUMN, [rect('kid', 200, 40)]);
    const result = build(wide, { x: 0, y: 0, width: 200, height: 72 });
    expect(result.warnings).toContain(TOO_BIG);
  });

  it('main axis: a fixed child as wide as the box fits when it takes both paddings off', () => {
    const row = card(ROW, [rect('kid', 200, 20, ignoring('start', 'end'))]);
    expect(build(row).warnings).toEqual([]);
  });
});
