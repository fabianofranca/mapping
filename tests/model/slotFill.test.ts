import { describe, expect, it } from 'vitest';
import { setFieldValue, type Project } from '../../src/model';
import {
  addFill,
  layout,
  r,
  rectOf,
  slotFillWith,
  std,
  type ComponentEdit,
  type FillLibrary,
} from '../support/slotFillLibrary';

// A `fill` axis in a slot takes the slot's share (stage #3350, SF1, decisions 2 to 7): the cross axis of a
// `row`/`column` takes the slot's content, a grid child takes its cell and its line, a `none` slot gives the
// slot box. A `hug` parent measures a `fill` or stretched child by its content. Every test adds the markings
// with wrong rectangles; the layout must give the rectangle each test states.

/** Edits the root `sizing` of a type. */
const sized =
  (sizing: Record<string, unknown>): ComponentEdit =>
  (c) => ({ ...c, sizing });
const withRoot =
  (root: Record<string, unknown>): ComponentEdit =>
  (c) => ({ ...c, template: { ...(c.template as object), ...root } });

/** A `list` sized 400 × 300 (a `fill` list outside a slot would take the room to the image's edge). */
const list400 = (edits: Parameters<typeof slotFillWith>[0] = {}): FillLibrary =>
  slotFillWith({ list: sized({ width: 400, height: 300 }), ...edits });

function bars(lib: FillLibrary, parent: string, n: number, p: Project): Project {
  let out = p;
  for (let i = 1; i <= n; i++)
    out = addFill(lib, out, `B${i}`, 'bar', r(1, 1, 40, 40), { parentId: parent });
  return out;
}

describe('a column slot: the cross axis takes the content, whatever the align', () => {
  for (const align of ['start', 'center', 'end'] as const) {
    it(`align ${align}: a bar in a list of 400 × 300 is 384 wide at x 8`, () => {
      const lib = list400();
      let p = addFill(lib, lib.base, 'L', 'list', r(0, 0, 10, 10));
      p = setFieldValue(p, 'A_L', 'align', align);
      p = bars(lib, 'L', 1, p);
      const laid = layout(lib, p);
      expect(rectOf(laid, 'L')).toEqual(r(0, 0, 400, 300));
      expect(rectOf(laid, 'B1')).toEqual(r(8, 8, 384, 40));
    });
  }

  it('the second bar sits below the first, one gap away, with the same share', () => {
    const lib = list400();
    const laid = layout(
      lib,
      bars(lib, 'L', 2, addFill(lib, lib.base, 'L', 'list', r(0, 0, 10, 10))),
    );
    expect(rectOf(laid, 'B2')).toEqual(r(8, 56, 384, 40));
  });
});

describe('a grid slot: a fill axis takes the cell', () => {
  const cells400 = (edits: Parameters<typeof slotFillWith>[0] = {}): FillLibrary =>
    slotFillWith({ cells: sized({ width: 400, height: 'hug' }), ...edits });
  const grid = (lib: FillLibrary, columns: number, n: number): Project => {
    let p = addFill(lib, lib.base, 'C', 'cells', r(0, 0, 10, 10));
    p = setFieldValue(p, 'A_C', 'columns', columns);
    return bars(lib, 'C', n, p);
  };

  it('four bars, 2 columns: 188 wide at x 8 and 204', () => {
    const lib = cells400();
    const laid = layout(lib, grid(lib, 2, 4));
    expect(rectOf(laid, 'B1')).toEqual(r(8, 8, 188, 40));
    expect(rectOf(laid, 'B2')).toEqual(r(204, 8, 188, 40));
    expect(rectOf(laid, 'B3')).toEqual(r(8, 56, 188, 40));
    expect(rectOf(laid, 'B4')).toEqual(r(204, 56, 188, 40));
  });

  it('four bars, 3 columns: about 123 wide at x 8, 139 and 269', () => {
    const lib = cells400();
    const laid = layout(lib, grid(lib, 3, 4));
    const [a, b, c] = ['B1', 'B2', 'B3'].map((id) => rectOf(laid, id));
    expect(a?.x).toBe(8);
    expect(b?.x).toBeGreaterThanOrEqual(138);
    expect(b?.x).toBeLessThanOrEqual(140);
    expect(c?.x).toBeGreaterThanOrEqual(268);
    expect(c?.x).toBeLessThanOrEqual(270);
    for (const rect of [a, b, c]) {
      expect(rect?.width).toBeGreaterThanOrEqual(122);
      expect(rect?.width).toBeLessThanOrEqual(124);
    }
    expect(rectOf(laid, 'B4')).toMatchObject({ x: 8, y: 56 });
  });

  it('on the lines axis a fill child takes its line extent: the largest contribution in the line', () => {
    const lib = cells400({
      bar: sized({ width: 100, height: 'fill' }),
    });
    let p = addFill(lib, lib.base, 'C', 'cells', r(0, 0, 10, 10));
    p = addFill(lib, p, 'D', 'dot', r(1, 1, 40, 40), { parentId: 'C' });
    p = bars(lib, 'C', 3, p);
    const laid = layout(lib, p);
    // Line 1: the dot (40) and a fill-height bar: the bar takes 40. Line 2: two fill-height bars, with no
    // other contribution: each takes its own content measure, the bar's floor (`minSize` 8).
    expect(rectOf(laid, 'D')).toMatchObject({ y: 8, height: 40 });
    expect(rectOf(laid, 'B1')).toMatchObject({ x: 204, y: 8, height: 40 });
    expect(rectOf(laid, 'B2')).toMatchObject({ x: 8, y: 56, height: 40 });
    expect(rectOf(laid, 'B3')).toMatchObject({ x: 204, y: 56, height: 40 });
  });
});

describe('a hug parent measures a fill child by its content (decision 3)', () => {
  const stackWith = (text: string, edits: Parameters<typeof slotFillWith>[0] = {}) => {
    const lib = slotFillWith(edits);
    let p = addFill(lib, lib.base, 'S', 'stack', r(10, 10, 40, 40));
    p = addFill(lib, p, 'L', 'label', r(1, 1, 40, 40), { parentId: 'S' });
    p = setFieldValue(p, 'A_L', 'text', text);
    p = addFill(lib, p, 'B', 'bar', r(1, 1, 300, 40), { parentId: 'S' });
    return layout(lib, p);
  };

  /** The label's own width (what the measurer gives the text) and the 16 of the slot's padding. */
  const checkHug = (laid: Project, label: number): void => {
    expect(rectOf(laid, 'L').width).toBe(label);
    expect(rectOf(laid, 'B')).toMatchObject({ x: 18, width: label });
    expect(rectOf(laid, 'S').width).toBe(label + 16);
  };

  it('a Second label and a bar: the bar is as wide as the label and the stack 16 more', () => {
    const laid = stackWith('Second');
    checkHug(laid, rectOf(laid, 'L').width);
    expect(rectOf(laid, 'L').width).toBeGreaterThanOrEqual(47);
    expect(rectOf(laid, 'L').width).toBeLessThanOrEqual(48);
  });

  it('shrinks with the text: with Hi the bar and the stack follow the shorter label', () => {
    const laid = stackWith('Hi');
    checkHug(laid, rectOf(laid, 'L').width);
    expect(rectOf(laid, 'L').width).toBeLessThan(20);
    expect(rectOf(stackWith('Second'), 'S').width).toBeGreaterThan(
      rectOf(laid, 'S').width,
    );
  });

  it('the same with a stretch slot', () => {
    const stretch: ComponentEdit = (c) => {
      const template = c.template as { children: { layout: object }[] };
      return {
        ...c,
        template: {
          ...template,
          children: [
            {
              ...template.children[0],
              layout: { ...template.children[0]?.layout, align: 'stretch' },
            },
          ],
        },
      };
    };
    for (const text of ['Second', 'Hi']) {
      const laid = stackWith(text, { stack: stretch });
      checkHug(laid, rectOf(laid, 'L').width);
    }
  });
});

describe('a row slot: the main axis is the size, not the room (decision 2)', () => {
  // Decision 18 of #5441 changed this (was: each 120 wide, the row 264 × 56): a `fill` main axis is a weight of 1.
  // Decision 12 of #5511: a `hug` row counts that child by its content measure; an empty bar has none, so its
  // content measure is its floor (`minSize` 8, owner's decision 7) and the bars sit at 8 each.
  it('two bars in a row: an empty bar counts by its content, which is its floor', () => {
    let p = addFill(std, std.base, 'R', 'row', r(10, 10, 40, 40));
    p = bars(std, 'R', 2, p);
    const laid = layout(std, p);
    const [b1, b2, row] = [rectOf(laid, 'B1'), rectOf(laid, 'B2'), rectOf(laid, 'R')];
    expect(b1).toMatchObject({ x: 18, width: 8, height: 40 });
    expect(b2.x).toBe(b1.x + b1.width + 8);
    expect(b2.width).toBe(b1.width);
    expect(row.width).toBe(8 + b1.width + 8 + b2.width + 8);
  });

  it('a bar with content in a hug row is laid out at its content measure', () => {
    const lib = slotFillWith({
      bar: (c) => ({
        ...c,
        template: {
          ...(c.template as object),
          layout: { type: 'row' },
          children: [{ type: 'frame', width: 60, height: 20, fill: '#FFFFFF' }],
        },
      }),
    });
    let p = addFill(lib, lib.base, 'R', 'row', r(10, 10, 40, 40));
    p = bars(lib, 'R', 2, p);
    const laid = layout(lib, p);
    const [b1, b2, row] = [rectOf(laid, 'B1'), rectOf(laid, 'B2'), rectOf(laid, 'R')];
    expect(b1.width).toBe(60);
    expect(b2.width).toBe(60);
    expect(row.width).toBe(8 + 60 + 8 + 60 + 8);
  });
});

describe('a none slot (decision 6)', () => {
  it('plain none: a bar at offset x 50 in a panel is 150 wide, up to the slot box far edge', () => {
    let p = addFill(std, std.base, 'P', 'panel', r(100, 100, 40, 40));
    p = addFill(std, p, 'B', 'bar', r(150, 110, 40, 40), { parentId: 'P' });
    const laid = layout(std, p);
    expect(rectOf(laid, 'P')).toEqual(r(100, 100, 200, 120));
    expect(rectOf(laid, 'B')).toMatchObject({ x: 150, width: 150 });
  });

  it('aligned none: a bar in a center is 200 wide at x 0 of the slot', () => {
    let p = addFill(std, std.base, 'C', 'center', r(100, 100, 40, 40));
    p = addFill(std, p, 'B', 'bar', r(130, 110, 40, 40), { parentId: 'C' });
    const laid = layout(std, p);
    expect(rectOf(laid, 'B')).toMatchObject({ x: 100, width: 200 });
  });
});

describe('limits (decision 7) and idempotence', () => {
  it('a root maxWidth caps the share and the capped axis stays at the start', () => {
    const lib = list400({ bar: withRoot({ maxWidth: 100 }) });
    const laid = layout(
      lib,
      bars(lib, 'L', 1, addFill(lib, lib.base, 'L', 'list', r(0, 0, 10, 10))),
    );
    expect(rectOf(laid, 'B1')).toMatchObject({ x: 8, width: 100 });
  });

  it('the bar minSize floors a share smaller than it', () => {
    const lib = slotFillWith({ list: sized({ width: 20, height: 300 }) });
    const laid = layout(
      lib,
      bars(lib, 'L', 1, addFill(lib, lib.base, 'L', 'list', r(0, 0, 10, 10))),
    );
    expect(rectOf(laid, 'B1').width).toBe(8);
  });

  it('laying out a laid-out project changes nothing', () => {
    const lib = list400();
    const once = layout(
      lib,
      bars(lib, 'L', 3, addFill(lib, lib.base, 'L', 'list', r(0, 0, 10, 10))),
    );
    expect(layout(lib, once).markings).toEqual(once.markings);
  });
});
