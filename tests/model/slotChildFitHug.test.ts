import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  childrenOutOfTheirSlot,
  layoutTrees,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { base, catalog, put } from '../support/material3Adoption';

// Decision 13 of #5511 (A2): the empty `hug` slot's area grows to its side, so a child of the Scaffold's `bottomBar`
// (the slot sits at the far edge of the component) is not reported as out of its slot (a 360 × 800 container).

type Order = 'bars-first' | 'content-first';
type Bottom = 'bottom-app-bar' | 'navigation-bar';

function screen(bottom: Bottom | null, order: Order): Project {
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
  const bars = (p0: Project): Project => {
    const top = put(p0, {
      markingId: 'T',
      typeId: 'top-app-bar',
      parentId: 'S',
      slot: 'topBar',
      rect: { x: 0, y: 0, width: 360, height: 64 },
      values: { composable: 'TopAppBar', title: 'Title' } as NewComponentArgs['values'],
    });
    return bottom === null
      ? top
      : put(top, {
          markingId: 'B',
          typeId: bottom,
          parentId: 'S',
          slot: 'bottomBar',
          rect: { x: 0, y: 720, width: 360, height: 80 },
        });
  };
  const content = (p0: Project): Project =>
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
  p = order === 'bars-first' ? content(bars(p)) : bars(content(p));
  return layoutTrees(p, catalog, approximateMeasurer).project;
}

const ORDERS: readonly Order[] = ['bars-first', 'content-first'];
const BOTTOMS: readonly Bottom[] = ['bottom-app-bar', 'navigation-bar'];

describe('a Scaffold bar in its hug slot is not out of its slot', () => {
  for (const bottom of BOTTOMS) {
    for (const order of ORDERS) {
      it(`${bottom}, ${order}: childrenOutOfTheirSlot lists none`, () => {
        const laid = screen(bottom, order);
        const out = childrenOutOfTheirSlot(laid, catalog, 'S', approximateMeasurer, [
          { id: 'T', slot: 'topBar', typeId: 'top-app-bar' },
          { id: 'B', slot: 'bottomBar', typeId: bottom },
        ]);
        expect([...out]).toEqual([]);
      });
    }
  }
});

describe('a slot that is not at the far edge still runs to it', () => {
  it('the topBar, at the start edge, still runs to the far edge', () => {
    const laid = screen(null, 'bars-first');
    const out = childrenOutOfTheirSlot(laid, catalog, 'S', approximateMeasurer, [
      { id: 'T', slot: 'topBar', typeId: 'top-app-bar' },
    ]);
    expect([...out]).toEqual([]);
  });
});
