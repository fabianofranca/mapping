import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createLayoutCache,
  layoutTrees,
  setFieldValue,
  sizeDifferences,
  type Project,
  type Rect,
  type TextMeasurer,
} from '../../src/model';
import {
  addSized,
  rectOf,
  sizeBase,
  sizeCatalog,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';

// The pending item "size differs from its materialization" (stage #3136, MZ3, decision 20): the model's
// `sizeDifferences` compares each materialized marking's stored rectangle with the layout of its tree, with a
// tolerance of 1 image pixel per axis, and memoizes the answer per tree (`createLayoutCache`).

const std: SizeLibrary = { catalog: sizeCatalog, base: sizeBase };
const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** A `box` with two `label`s, a `sized` and a `bar`, as a person or an agent left them (wrong rectangles). */
function scene(): Project {
  let p = addSized(std, std.base, 'B', 'box', r(20, 20, 10, 10));
  p = addSized(std, p, 'L1', 'label', r(28, 28, 5, 5), { parentId: 'B' });
  p = addSized(std, p, 'L2', 'label', r(40, 28, 5, 5), { parentId: 'B' });
  p = addSized(std, p, 'S', 'sized', r(20, 150, 100, 60));
  return p;
}
const laidOut = (p: Project): Project =>
  layoutTrees(p, std.catalog, approximateMeasurer).project;
const withRect = (p: Project, id: string, rect: Rect): Project => ({
  ...p,
  markings: p.markings.map((m) => (m.id === id ? { ...m, rect } : m)),
});
const diffs = (p: Project, cache = createLayoutCache()): string[] =>
  [...sizeDifferences(p, std.catalog, approximateMeasurer, cache).keys()].sort();

/** A measurer that counts how many times it is asked, to see which trees an edit measured again. */
function countingMeasurer(): { measure: TextMeasurer; calls: () => number } {
  let calls = 0;
  return {
    measure: (...args) => {
      calls++;
      return approximateMeasurer(...args);
    },
    calls: () => calls,
  };
}

describe('sizeDifferences', () => {
  it('lists the markings of a tree whose stored rectangles are not the layout', () => {
    // Wrong rectangles are what `scene` leaves: the box and the labels differ; `S` (no value yet) takes its size.
    expect(diffs(scene())).toEqual(['B', 'L1', 'L2']);
  });

  it('lists nothing for a laid-out tree', () => {
    expect(diffs(laidOut(scene()))).toEqual([]);
  });

  it('names the component annotation of each marking', () => {
    const found = sizeDifferences(scene(), std.catalog, approximateMeasurer);
    expect(found.get('B')).toBe('A_B');
    expect(found.get('L1')).toBe('A_L1');
  });

  it('flags a hand-edited rectangle and tolerates 1 px per axis', () => {
    const laid = laidOut(scene());
    const l1 = rectOf(laid, 'L1');
    expect(diffs(withRect(laid, 'L1', { ...l1, width: l1.width + 1 }))).toEqual([]);
    expect(diffs(withRect(laid, 'L1', { ...l1, height: l1.height - 1 }))).toEqual([]);
    expect(diffs(withRect(laid, 'L1', { ...l1, width: l1.width + 2 }))).toEqual(['L1']);
    expect(diffs(withRect(laid, 'L1', { ...l1, height: l1.height + 5 }))).toEqual(['L1']);
  });

  it('flags a `$field` marking stretched by hand only when its field has a value', () => {
    // No `w`/`h` yet: the layout takes the current size into the fields, so a stretched rectangle is what it asks.
    let empty = setFieldValue(scene(), 'A_S', 'w', null);
    empty = setFieldValue(empty, 'A_S', 'h', null);
    const stretched = withRect(empty, 'S', r(20, 150, 123, 77));
    expect(diffs(stretched)).not.toContain('S');
    // With the field written (by the layout or by a person) the rectangle must follow it.
    let withField = setFieldValue(scene(), 'A_S', 'w', 100);
    withField = setFieldValue(withField, 'A_S', 'h', 60);
    expect(diffs(withField)).not.toContain('S');
    expect(diffs(withRect(withField, 'S', r(20, 150, 123, 60)))).toContain('S');
    expect(diffs(withRect(withField, 'S', r(20, 150, 100, 61)))).not.toContain('S');
  });

  it('tolerates up to 5% on a `hug` axis and keeps 1 px on a fixed, field or `fill` one (#3310)', () => {
    // `L1` is `hug` × `hug`: a text-sized axis tolerates max(1 px, 5% of the layout's size).
    const laid = laidOut(scene());
    const l1 = rectOf(laid, 'L1');
    const widen = (share: number): Project =>
      withRect(laid, 'L1', { ...l1, width: l1.width * (1 + share) });
    expect(l1.width * 0.04).toBeGreaterThan(1);
    expect(diffs(widen(0.04))).toEqual([]);
    expect(diffs(widen(0.06))).toEqual(['L1']);
    const taller = (share: number): Project =>
      withRect(laid, 'L1', { ...l1, height: l1.height * (1 + share) });
    expect(l1.height * 0.04).toBeGreaterThan(0.5);
    expect(diffs(taller(0.2))).toEqual(['L1']);
    // A field axis keeps 1 px: `S` 2 px wider than its `w` is flagged, however wide it is.
    let withField = setFieldValue(scene(), 'A_S', 'w', 100);
    withField = setFieldValue(withField, 'A_S', 'h', 60);
    expect(diffs(withRect(withField, 'S', r(20, 150, 102, 60)))).toContain('S');
    // A `fill` axis keeps 1 px: `BAR` 2 px narrower than its row is flagged.
    const bar = laidOut(addSized(std, std.base, 'BAR', 'bar', r(40, 700, 10, 10)));
    const barRect = rectOf(bar, 'BAR');
    expect(diffs(bar)).toEqual([]);
    expect(diffs(withRect(bar, 'BAR', { ...barRect, width: barRect.width - 2 }))).toEqual(
      ['BAR'],
    );
    expect(diffs(withRect(bar, 'BAR', { ...barRect, width: barRect.width - 1 }))).toEqual(
      [],
    );
  });

  it('is empty for an empty catalog and for a project with no materialized marking', () => {
    expect(sizeDifferences(scene(), new Map(), approximateMeasurer).size).toBe(0);
    expect(sizeDifferences(std.base, std.catalog, approximateMeasurer).size).toBe(0);
  });
});

describe('createLayoutCache: an edit recomputes only its tree', () => {
  /** Two boxes with a label each, laid out, so that no tree differs. */
  function twoTrees(): Project {
    let p = addSized(std, std.base, 'B1', 'box', r(20, 20, 10, 10));
    p = addSized(std, p, 'T1', 'label', r(28, 28, 5, 5), { parentId: 'B1' });
    p = addSized(std, p, 'B2', 'box', r(20, 300, 10, 10));
    p = addSized(std, p, 'T2', 'label', r(28, 308, 5, 5), { parentId: 'B2' });
    return laidOut(p);
  }

  it('answers again, with no measuring, for the same project', () => {
    const p = twoTrees();
    const cache = createLayoutCache();
    const counting = countingMeasurer();
    sizeDifferences(p, std.catalog, counting.measure, cache);
    const first = counting.calls();
    expect(first).toBeGreaterThan(0);
    sizeDifferences(p, std.catalog, counting.measure, cache);
    expect(counting.calls()).toBe(first);
  });

  it('measures only the tree of the edited marking', () => {
    const p = twoTrees();
    const cache = createLayoutCache();
    const counting = countingMeasurer();
    sizeDifferences(p, std.catalog, counting.measure, cache);
    const full = counting.calls();
    const edited = setFieldValue(p, 'A_T1', 'text', 'A longer text for the first label');
    const before = counting.calls();
    expect([
      ...sizeDifferences(edited, std.catalog, counting.measure, cache).keys(),
    ]).toEqual(['B1', 'T1'].sort());
    const one = counting.calls() - before;
    expect(one).toBeGreaterThan(0);
    // One tree of the two: never more than measuring both again (the edited text now wraps, so
    // its tree costs more measures than before; the other tree stays cached).
    expect(one).toBeLessThanOrEqual(full);
  });

  it('gives the same answer with and without the cache', () => {
    const p = setFieldValue(twoTrees(), 'A_T2', 'text', 'another text');
    const cache = createLayoutCache();
    sizeDifferences(twoTrees(), std.catalog, approximateMeasurer, cache);
    expect([...sizeDifferences(p, std.catalog, approximateMeasurer, cache)]).toEqual([
      ...sizeDifferences(p, std.catalog, approximateMeasurer),
    ]);
  });

  it('starts over when the catalog or the measurer is another', () => {
    const p = twoTrees();
    const cache = createLayoutCache();
    sizeDifferences(p, std.catalog, approximateMeasurer, cache);
    const counting = countingMeasurer();
    sizeDifferences(p, std.catalog, counting.measure, cache);
    expect(counting.calls()).toBeGreaterThan(0);
  });
});
