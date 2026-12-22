import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createDrawingCache,
  layoutTrees,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { at, base, catalog, put } from '../support/material3Adoption';

// Decision 14 of #5441: the Scaffold is a column. The top bar and the bottom bar `hug`, the content `fill`s what is
// left between them, whatever the order the children were created in (density 1, a 360 × 800 container).

type Order = 'bars-first' | 'content-first';

interface Options {
  readonly top?: 'small' | 'medium' | 'large' | null;
  readonly bottom?: boolean;
  readonly order: Order;
}

function screen({ top = 'small', bottom = true, order }: Options): Project {
  let p = base(360);
  p = put(p, {
    markingId: 'S',
    typeId: 'scaffold',
    rect: { x: 0, y: 0, width: 360, height: 800 },
    values: {
      width: 'fillMaxWidth',
      height: 'fillMaxHeight',
    } as NewComponentArgs['values'],
  });
  const bar = (p0: Project) =>
    top === null
      ? p0
      : put(p0, {
          markingId: 'T',
          typeId: 'top-app-bar',
          parentId: 'S',
          slot: 'topBar',
          rect: { x: 0, y: 0, width: 360, height: 64 },
          values: {
            composable: {
              small: 'TopAppBar',
              medium: 'MediumTopAppBar',
              large: 'LargeTopAppBar',
            }[top],
            title: 'Title',
          } as NewComponentArgs['values'],
        });
  const nav = (p0: Project) =>
    bottom
      ? put(p0, {
          markingId: 'N',
          typeId: 'navigation-bar',
          parentId: 'S',
          slot: 'bottomBar',
          rect: { x: 0, y: 720, width: 360, height: 80 },
        })
      : p0;
  const content = (p0: Project) =>
    put(p0, {
      markingId: 'L',
      typeId: 'lazy-column',
      parentId: 'S',
      slot: 'content',
      rect: { x: 0, y: 0, width: 10, height: 10 },
      values: {
        width: 'fillMaxWidth',
        height: 'fillMaxHeight',
      } as NewComponentArgs['values'],
    });
  p = order === 'bars-first' ? content(nav(bar(p))) : nav(bar(content(p)));
  return layoutTrees(p, catalog, approximateMeasurer).project;
}

const ORDERS: readonly Order[] = ['bars-first', 'content-first'];

describe('the Scaffold content lies between the bars', () => {
  for (const order of ORDERS) {
    describe(order, () => {
      it('a small top bar and a navigation bar: the content is 64..720', () => {
        const laid = screen({ order });
        expect(at(laid, 'L').y).toBe(64);
        expect(at(laid, 'L').y + at(laid, 'L').height).toBe(720);
        expect(at(laid, 'L').width).toBe(360);
      });

      it('a medium top bar: the content is 112..720', () => {
        const laid = screen({ top: 'medium', order });
        expect(at(laid, 'T').height).toBe(112);
        expect(at(laid, 'L').y).toBe(112);
        expect(at(laid, 'L').y + at(laid, 'L').height).toBe(720);
      });

      it('a medium top bar gives no component-overflow', () => {
        const laid = screen({ top: 'medium', order });
        const drawing = createDrawingCache()(laid, catalog, approximateMeasurer, 0);
        expect(drawing.get('S')!.overflow).toBe(false);
      });

      it('no bottom bar: the content is 64..800', () => {
        const laid = screen({ bottom: false, order });
        expect(at(laid, 'L').y).toBe(64);
        expect(at(laid, 'L').y + at(laid, 'L').height).toBe(800);
      });
    });
  }
});

describe('the Scaffold template', () => {
  it('keeps the slot ids, so stored children keep their slot', () => {
    const laid = screen({ order: 'bars-first' });
    const slots = laid.markings.filter((m) => m.parentId === 'S').map((m) => m.slot);
    expect(new Set(slots)).toEqual(new Set(['topBar', 'bottomBar', 'content']));
  });
});
