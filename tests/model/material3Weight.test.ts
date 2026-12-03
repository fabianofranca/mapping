// LA5 (#2873, stage #1905, decision 14): the root `weight` of the Material 3 types is laid out by the continuous layout
// (#3136): a child with a value shares the free main-axis space of a `row`/`column` slot by weight, and an empty one
// keeps its size.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  layoutTrees,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { at, base, catalog, component, put } from '../support/material3Adoption';

const values = (v: object) => v as NewComponentArgs['values'];
const laid = (p: Project) => layoutTrees(p, catalog, approximateMeasurer).project;

describe('Material 3 root weight: the 21 types declare it', () => {
  it('each component that has a `weight` field maps it to the root key', () => {
    const ids = [
      'surface',
      'box',
      'row',
      'column',
      'lazy-column',
      'lazy-row',
      'lazy-vertical-grid',
      'flow-row',
      'spacer',
      'horizontal-pager',
      'text',
      'image',
      'button',
      'text-field',
      'card',
      'slider',
      'search-bar',
      'secure-text-field',
      'carousel',
      'pull-to-refresh',
      'swipe-to-dismiss',
    ];
    expect(ids).toHaveLength(21);
    for (const id of ids) expect(component(id).weight, id).toEqual({ $field: 'weight' });
  });
});

describe('Material 3 root weight: the layout shares the free space', () => {
  it('a row of 384 shares the free width of three spacers by weight', () => {
    let p = put(base(), {
      markingId: 'R',
      typeId: 'row',
      rect: { x: 0, y: 0, width: 384, height: 100 },
      values: values({ width: 'fixed', fixedWidth: 384, padding: 0, spacing: 0 }),
    });
    const spacers: [string, object][] = [
      ['S1', { width: 'fixed', fixedWidth: 96 }],
      ['S2', { width: 'fill', weight: 1 }],
      ['S3', { width: 'fill', weight: 2 }],
    ];
    for (const [id, v] of spacers)
      p = put(p, {
        markingId: id,
        typeId: 'spacer',
        parentId: 'R',
        rect: { x: 0, y: 0, width: 96, height: 24 },
        values: values(v),
      });
    const l = laid(p);
    expect(at(l, 'S1')).toMatchObject({ x: 0, width: 96 });
    expect(at(l, 'S2')).toMatchObject({ x: 96, width: 96 });
    expect(at(l, 'S3')).toMatchObject({ x: 192, width: 192 });
  });

  it('a column shares its height between two weighted texts', () => {
    let p = put(base(), {
      markingId: 'C',
      typeId: 'column',
      rect: { x: 0, y: 0, width: 200, height: 400 },
      values: values({
        width: 'fixed',
        fixedWidth: 200,
        height: 'fixed',
        fixedHeight: 400,
      }),
    });
    for (const id of ['T1', 'T2'])
      p = put(p, {
        markingId: id,
        typeId: 'text',
        parentId: 'C',
        rect: { x: 0, y: 0, width: 100, height: 20 },
        values: values({ height: 'fill', weight: 1 }),
      });
    const l = laid(p);
    expect(at(l, 'T1').height).toBe(at(l, 'T2').height);
    expect(at(l, 'T1').height).toBeGreaterThan(100);
  });

  it('an empty weight does not grow', () => {
    let p = put(base(), {
      markingId: 'R',
      typeId: 'row',
      rect: { x: 0, y: 0, width: 384, height: 100 },
      values: values({ width: 'fixed', fixedWidth: 384, padding: 0, spacing: 0 }),
    });
    p = put(p, {
      markingId: 'S1',
      typeId: 'spacer',
      parentId: 'R',
      rect: { x: 0, y: 0, width: 96, height: 24 },
      values: values({ width: 'fixed', fixedWidth: 96 }),
    });
    expect(at(laid(p), 'S1').width).toBe(96);
  });
});
