// C2 (#5137, delivery #5128, decision 26): `layout.itemSize` on a `row`/`column` slot imposes each child's size on the
// main axis (a pager): parse, the resolved layout, Arrange's `layoutChildren`/`contentExtent` and `layoutScreen`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { approximateMeasurer } from '../../../src/model';
import type { Rect } from '../../../src/model';
import {
  contentExtent,
  layoutChildren,
  resolveSlotLayout,
  type ResolvedSlotLayout,
} from '../../../src/model/components/arrange';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import type { Box } from '../../../src/model/components/instantiate';
import { layoutScreen, type LayoutNode } from '../../../src/model/components/layout';
import { loadLibrary } from '../../../src/model/components/library';
import { validateComponent } from '../../../src/model/components/parseComponent';
import type { SlotTemplate } from '../../../src/model/components/componentFormat';

type Json = Record<string, unknown>;
const V4 = 'only allowed with formatVersion 4';

function file(layout: Json, formatVersion = 4): Json {
  return {
    format: COMPONENT_FORMAT,
    formatVersion,
    id: 'c',
    name: 'C',
    size: { width: 300, height: 100 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [{ type: 'slot', id: 'items', layout }],
    },
  };
}
const issues = (layout: Json, version = 4): string[] =>
  validateComponent(file(layout, version) as never);
const PATH = 'template.children[0].layout.itemSize';

describe('itemSize: validation', () => {
  it('accepts "fill", a number and an expression on a row or a column', () => {
    expect(issues({ type: 'row', itemSize: 'fill' })).toEqual([]);
    expect(issues({ type: 'column', itemSize: 120 })).toEqual([]);
    expect(
      issues({ type: 'row', itemSize: { $mul: [{ $field: '$container.width' }, 0.8] } }),
    ).toEqual([]);
    expect(
      issues({ type: 'row', itemSize: { $field: 'page', default: 'fill' } }),
    ).toEqual([]);
  });

  it('refuses a value that is not "fill" or a number', () => {
    expect(issues({ type: 'row', itemSize: 'half' }).join('\n')).toContain(PATH);
    expect(issues({ type: 'row', itemSize: -4 }).join('\n')).toContain(PATH);
  });

  it('refuses it with wrap, at its path', () => {
    expect(issues({ type: 'row', wrap: 'wrap', itemSize: 'fill' })).toContain(
      `${PATH}: itemSize is not allowed with wrap`,
    );
  });

  it('refuses it on grid and none', () => {
    expect(issues({ type: 'grid', columns: 2, itemSize: 'fill' })).toContain(
      `${PATH}: itemSize needs a row or column layout`,
    );
    expect(issues({ type: 'none', itemSize: 100 })).toContain(
      `${PATH}: itemSize needs a row or column layout`,
    );
  });

  it('is only allowed with formatVersion 4', () => {
    expect(issues({ type: 'row', itemSize: 'fill' }, 3)).toContain(`${PATH}: ${V4}`);
  });
});

const slotWith = (layout: Json): SlotTemplate => ({ type: 'slot', layout }) as never;

describe('itemSize: the resolved layout', () => {
  it('"fill", a number and an expression', () => {
    expect(
      resolveSlotLayout(slotWith({ type: 'row', itemSize: 'fill' }), {}).itemSize,
    ).toBe('fill');
    expect(resolveSlotLayout(slotWith({ type: 'row', itemSize: 120 }), {}).itemSize).toBe(
      120,
    );
    const byField = slotWith({ type: 'column', itemSize: { $field: 'page' } });
    expect(resolveSlotLayout(byField, { page: 80 }).itemSize).toBe(80);
    expect(resolveSlotLayout(byField, { page: 'fill' }).itemSize).toBe('fill');
  });

  it('is absent without the key, and on grid and none', () => {
    expect(resolveSlotLayout(slotWith({ type: 'row' }), {}).itemSize).toBeUndefined();
    expect(
      resolveSlotLayout(slotWith({ type: 'none', itemSize: 10 }), {}).itemSize,
    ).toBeUndefined();
  });
});

const flow = (
  type: ResolvedSlotLayout['type'],
  extra: Partial<ResolvedSlotLayout> = {},
): ResolvedSlotLayout => ({
  type,
  gap: 8,
  padding: { top: 0, right: 0, bottom: 0, left: 0 },
  align: 'start',
  justify: 'start',
  reverse: false,
  wrap: 'none',
  lineGap: 0,
  ...extra,
});
const box = (x: number, y: number, width: number, height: number): Box => ({
  x,
  y,
  width,
  height,
});
const SLOT = box(0, 0, 300, 50);
// Children of different sizes, one of them weighted (a weight would otherwise share the free space).
const KIDS = [
  { box: box(0, 0, 40, 30) },
  { box: box(0, 0, 500, 20) },
  { box: box(0, 0, 10, 50), weight: 1, minMain: 5 },
  { box: box(0, 0, 90, 40) },
];

describe('layoutChildren with itemSize', () => {
  it('"fill": each child gets the slot content width, placed with the gap', () => {
    const out = layoutChildren(SLOT, flow('row', { itemSize: 'fill' }), KIDS);
    expect(out.map((b) => b.width)).toEqual([300, 300, 300, 300]);
    expect(out.map((b) => b.x)).toEqual([0, 308, 616, 924]);
    // The cross axis behaves as today (align start: each child keeps its own height).
    expect(out.map((b) => b.height)).toEqual([30, 20, 50, 40]);
  });

  it('the padding is taken from the extent', () => {
    const padding = { top: 0, right: 20, bottom: 0, left: 10 };
    const out = layoutChildren(SLOT, flow('row', { itemSize: 'fill', padding }), KIDS);
    expect(out.map((b) => b.width)).toEqual([270, 270, 270, 270]);
    expect(out[0]?.x).toBe(10);
  });

  it('a number of px, on a column, is the height', () => {
    const out = layoutChildren(
      box(0, 0, 100, 400),
      flow('column', { itemSize: 120 }),
      KIDS,
    );
    expect(out.map((b) => b.height)).toEqual([120, 120, 120, 120]);
    expect(out.map((b) => b.y)).toEqual([0, 128, 256, 384]);
  });

  it('without itemSize nothing changes', () => {
    const out = layoutChildren(SLOT, flow('row'), KIDS);
    expect(out[0]?.width).toBe(40);
    expect(out[1]?.width).toBe(500);
  });
});

describe('contentExtent with itemSize', () => {
  it('a number is the main size of each child', () => {
    const extent = contentExtent(flow('row', { itemSize: 100 }), KIDS, null);
    expect(extent.width).toBe(4 * 100 + 3 * 8);
  });

  it('"fill" asks the children for their own size (no extent to give)', () => {
    const plain = contentExtent(flow('row'), KIDS, null);
    const filled = contentExtent(flow('row', { itemSize: 'fill' }), KIDS, null);
    expect(filled.width).toBe(plain.width);
  });
});

describe('the same slot through `layoutScreen`', () => {
  const DIR = 'tests/fixtures/materialized-size';
  const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');
  const withItemSize = (itemSize: unknown) => (raw: Json) => {
    const template = raw.template as Json;
    const slot = (template.children as Json[])[0] as Json;
    return {
      ...raw,
      sizing: { width: 300, height: 'hug' },
      template: {
        ...template,
        children: [{ ...slot, layout: { type: 'row', gap: 8, padding: 0, itemSize } }],
      },
    };
  };
  const run = (itemSize: unknown) => {
    const files = ['label', 'box', 'bar', 'sized'].map((id) => {
      const raw = JSON.parse(read(`components/${id}.json`)) as Json;
      return {
        path: `components/${id}.json`,
        text: JSON.stringify(id === 'box' ? withItemSize(itemSize)(raw) : raw),
      };
    });
    const library = loadLibrary([
      { path: 'materialized-size.spec.json', text: read('materialized-size.spec.json') },
      ...files,
    ]);
    expect(library.problems).toEqual([]);
    const node = (
      id: string,
      typeId: string,
      values: Json,
      children: LayoutNode[] = [],
    ) => ({ id, typeId, values, children }) as LayoutNode;
    const result = layoutScreen(
      {
        id: 's',
        name: 'Screen',
        width: 400,
        height: 852,
        background: '#FFF',
        roots: [
          {
            node: node('B', 'box', {}, [
              node('L', 'label', { text: 'Short' }),
              node('S', 'sized', { w: 50, h: 30 }),
              node('R', 'bar', {}),
              node('L2', 'label', { text: 'Other' }),
            ]),
          },
        ],
      },
      library,
      approximateMeasurer,
    );
    const boxOf = (id: string) =>
      (result.screen.instances.find((i) => i.id === id) as { box: Rect }).box;
    return { boxOf, result };
  };

  it('"fill": the four children of different sizing get 300 each, placed with the gap', () => {
    const { boxOf } = run('fill');
    expect(['L', 'S', 'R', 'L2'].map((id) => boxOf(id).width)).toEqual([
      300, 300, 300, 300,
    ]);
    const x0 = boxOf('L').x;
    expect(['L', 'S', 'R', 'L2'].map((id) => boxOf(id).x - x0)).toEqual([
      0, 308, 616, 924,
    ]);
  });

  it('a number: each child gets it', () => {
    const { boxOf } = run(120);
    expect(['L', 'S', 'R', 'L2'].map((id) => boxOf(id).width)).toEqual([
      120, 120, 120, 120,
    ]);
  });
});
