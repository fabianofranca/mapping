import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  layoutTrees,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { at, base, catalog, put } from '../support/material3Adoption';

// The case of #3350 (Material 3, density 2.875, a 1182 × 2560 container): a `Card` (`fill` × `hug`) in a
// `LazyColumn` takes the content width, and in a `LazyVerticalGrid` (`columns: 2`, spacing and padding 16 dp)
// takes its cell, so the second column does not cover the first.

const CARDS = ['C1', 'C2', 'C3', 'C4'];

function screen(typeId: 'lazy-column' | 'lazy-vertical-grid', values: object): Project {
  let p = base(1182);
  p = {
    ...p,
    containers: p.containers.map((c) =>
      c.id === 'I1' ? { ...c, height: 2560, density: 2.875 } : c,
    ),
  };
  p = put(p, {
    markingId: 'G',
    typeId,
    rect: { x: 0, y: 0, width: 1182, height: 2560 },
    values: {
      width: 'fillMaxWidth',
      height: 'fillMaxHeight',
      ...values,
    } as NewComponentArgs['values'],
  });
  for (const id of CARDS)
    p = put(p, {
      markingId: id,
      typeId: 'card',
      parentId: 'G',
      rect: { x: 147, y: 46, width: 1035, height: 299 },
      values: {
        width: 'fillMaxWidth',
        title: id,
        subtitle: 'Subtitle',
        supportingText: 'Supporting text',
      } as NewComponentArgs['values'],
    });
  return layoutTrees(p, catalog, approximateMeasurer).project;
}

describe('LazyColumn: the cards take the content width', () => {
  const laid = screen('lazy-column', { contentPadding: 16 });

  it('every card is 1090 wide at x 46', () => {
    for (const id of CARDS) {
      expect(at(laid, id).width).toBe(1090);
      expect(at(laid, id).x).toBe(46);
    }
  });
});

describe('LazyVerticalGrid: the cards take their cell', () => {
  const laid = screen('lazy-vertical-grid', {
    columns: 2,
    verticalArrangementSpacedBy: 16,
    horizontalArrangementSpacedBy: 16,
    contentPadding: 16,
  });

  it('every card is 522 wide (±1); the columns start at x 46 and 614 (±1)', () => {
    for (const id of CARDS) {
      expect(Math.abs(at(laid, id).width - 522)).toBeLessThanOrEqual(1);
    }
    expect(at(laid, 'C1').x).toBe(46);
    expect(at(laid, 'C3').x).toBe(46);
    expect(Math.abs(at(laid, 'C2').x - 614)).toBeLessThanOrEqual(1);
    expect(Math.abs(at(laid, 'C4').x - 614)).toBeLessThanOrEqual(1);
  });

  it('the second column does not overlap the first', () => {
    const first = at(laid, 'C1');
    expect(at(laid, 'C2').x).toBeGreaterThanOrEqual(first.x + first.width);
  });
});

describe('nested fill containers settle in one layout', () => {
  // Scaffold (fill × fill) › content slot › LazyColumn (fill × fill) › Card (fill × hug): each level takes the
  // share of the one above, within `MAX_PASSES`, and laying the result out again changes nothing.
  function chain(): Project {
    let p = base(600);
    p = put(p, {
      markingId: 'S',
      typeId: 'scaffold',
      rect: { x: 0, y: 0, width: 600, height: 800 },
      values: {
        width: 'fillMaxWidth',
        height: 'fillMaxHeight',
      } as NewComponentArgs['values'],
    });
    p = put(p, {
      markingId: 'L',
      typeId: 'lazy-column',
      parentId: 'S',
      slot: 'content',
      rect: { x: 0, y: 0, width: 10, height: 10 },
      values: {
        width: 'fillMaxWidth',
        height: 'fillMaxHeight',
        contentPadding: 16,
      } as NewComponentArgs['values'],
    });
    p = put(p, {
      markingId: 'C',
      typeId: 'card',
      parentId: 'L',
      rect: { x: 0, y: 0, width: 10, height: 10 },
      values: {
        width: 'fillMaxWidth',
        title: 'Card',
        subtitle: 'Subtitle',
        supportingText: 'Supporting text',
      } as NewComponentArgs['values'],
    });
    return layoutTrees(p, catalog, approximateMeasurer).project;
  }

  it('the card takes the lazy column content width, which takes the scaffold content slot', () => {
    const laid = chain();
    const column = at(laid, 'L');
    expect(column.width).toBe(at(laid, 'S').width);
    expect(at(laid, 'C').width).toBe(column.width - 32);
    expect(at(laid, 'C').x).toBe(column.x + 16);
  });

  it('is a fixed point: laying it out again changes nothing', () => {
    const laid = chain();
    expect(layoutTrees(laid, catalog, approximateMeasurer).project).toBe(laid);
  });
});
