import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createDrawingCache,
  layoutTrees,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { at, base, catalog, layoutOf, put } from '../support/material3Adoption';

// Decision 16 of #5441 (A2): the three lazy lists declare `"scroll": true` on their slot layout, so a `fill` child takes
// its content size on the scroll axis and the content may pass the box with no overflow warning.

const values = (v: Record<string, unknown>) => v as NewComponentArgs['values'];

function list(typeId: 'lazy-row' | 'lazy-column', cardCount: number): Project {
  let p = put(base(360), {
    markingId: 'L',
    typeId,
    rect: { x: 0, y: 0, width: 360, height: 200 },
    values: values({
      width: 'fixed',
      fixedWidth: 360,
      height: 'fixed',
      fixedHeight: 200,
    }),
  });
  for (let i = 0; i < cardCount; i++) {
    p = put(p, {
      markingId: `C${i}`,
      typeId: 'card',
      parentId: 'L',
      slot: 'content',
      rect: { x: 0, y: 0, width: 120, height: 80 },
      values: values({ width: 'fillMaxWidth', height: 'fillMaxHeight' }),
    });
  }
  return layoutTrees(p, catalog, approximateMeasurer).project;
}

describe('the lazy lists scroll', () => {
  it.each([['lazy-row'], ['lazy-column'], ['lazy-vertical-grid']])(
    '%s declares scroll on its slot layout',
    (id) => {
      expect(layoutOf(id).scroll).toBe(true);
    },
  );

  it('five fill cards in a lazy-row take their content width, with no overflow warning', () => {
    const laid = list('lazy-row', 5);
    const widths = [0, 1, 2, 3, 4].map((i) => at(laid, `C${i}`).width);
    // Content size: the same for every card (not a fifth of the row), and five of them pass the 360 box.
    expect(new Set(widths).size).toBe(1);
    expect(widths[0]).toBeGreaterThan(0);
    expect(widths[0]! * 5).toBeGreaterThan(360);
    const drawing = createDrawingCache()(laid, catalog, approximateMeasurer, 0).get('L')!;
    expect(drawing.overflow).toBe(false);
  });

  it('fill cards in a lazy-column take their content height, with no overflow warning', () => {
    const laid = list('lazy-column', 5);
    const heights = [0, 1, 2, 3, 4].map((i) => at(laid, `C${i}`).height);
    expect(new Set(heights).size).toBe(1);
    expect(heights[0]).toBeGreaterThan(0);
    expect(heights[0]! * 5).toBeGreaterThan(200);
    const drawing = createDrawingCache()(laid, catalog, approximateMeasurer, 0).get('L')!;
    expect(drawing.overflow).toBe(false);
  });
});
