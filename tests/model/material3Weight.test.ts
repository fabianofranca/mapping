// LA5 (#2873, stage #1905, decision 14), reworked for the child's own layout (#5491, decisions 18 and 19): the Material 3
// types declare no `weight` field and no root `weight`; the weight lives on the marking (`setChildLayout`). The
// continuous layout (#3136) shares the free main-axis space of a `row`/`column` slot by the marking weights, and an
// unweighted child keeps its size.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  layoutTrees,
  setChildLayout,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { SPEC_FILE, text } from '../support/material3Library';
import { at, base, catalog, component, put } from '../support/material3Adoption';

const specTypes = (
  JSON.parse(text(SPEC_FILE)) as {
    layers: { annotationTypes: { id: string; fields: { key: string }[] }[] }[];
  }
).layers.flatMap((l) => l.annotationTypes);

const values = (v: object) => v as NewComponentArgs['values'];
const weighted = (p: Project, id: string, weight: number): Project =>
  setChildLayout(p, id, { weight });
const laid = (p: Project) => layoutTrees(p, catalog, approximateMeasurer).project;

describe('Material 3 weight: the 21 types declare no weight field', () => {
  it('no component has a `weight` field or a root `weight` (the weight lives on the marking)', () => {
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
    for (const id of ids) {
      expect(component(id).weight, id).toBeUndefined();
      const keys = specTypes.find((t) => t.id === id)!.fields.map((f) => f.key);
      expect(keys, id).not.toContain('weight');
    }
  });
});

describe('Material 3 marking weight: the layout shares the free space', () => {
  it('a row of 384 shares the free width of three spacers by weight', () => {
    let p = put(base(), {
      markingId: 'R',
      typeId: 'row',
      rect: { x: 0, y: 0, width: 384, height: 100 },
      values: values({
        width: 'fixed',
        fixedWidth: 384,
        padding: 0,
        horizontalArrangementSpacedBy: 0,
      }),
    });
    const spacers: [string, object][] = [
      ['S1', { width: 'fixed', fixedWidth: 96 }],
      ['S2', { width: 'fillMaxWidth' }],
      ['S3', { width: 'fillMaxWidth' }],
    ];
    for (const [id, v] of spacers)
      p = put(p, {
        markingId: id,
        typeId: 'spacer',
        parentId: 'R',
        rect: { x: 0, y: 0, width: 96, height: 24 },
        values: values(v),
      });
    p = weighted(weighted(p, 'S2', 1), 'S3', 2);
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
        values: values({ height: 'fillMaxHeight' }),
      });
    p = weighted(weighted(p, 'T1', 1), 'T2', 1);
    const l = laid(p);
    expect(at(l, 'T1').height).toBe(at(l, 'T2').height);
    expect(at(l, 'T1').height).toBeGreaterThan(100);
  });

  it('a marking with no weight does not grow', () => {
    let p = put(base(), {
      markingId: 'R',
      typeId: 'row',
      rect: { x: 0, y: 0, width: 384, height: 100 },
      values: values({
        width: 'fixed',
        fixedWidth: 384,
        padding: 0,
        horizontalArrangementSpacedBy: 0,
      }),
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
