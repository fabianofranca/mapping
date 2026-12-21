// A5 (#5545, decision 23 of #5491): Arrange reads the grid and flow keys of a slot (fixed-size tracks, `justifyTracks`,
// `alignLines`, `reverseLines`), and `maxLines` of a slot hides the children past the last line.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  approximateMeasurer,
  arrangeMarking,
  createDrawingCache,
  type ComponentCatalog,
  type Project,
  type Rect,
} from '../../src/model';
import { SPEC_ID, componentProject } from './componentFixtures';
import { gridCatalog } from './gridFixtures';
import { marking } from './fixtures';

const box = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** A `row` container at `rect` holding `count` text children of 100 × 40. */
function withKids(
  catalog: ComponentCatalog,
  rect: Rect,
  count: number,
  size = { width: 100, height: 40 },
): Project {
  let p = addComponentMarking(
    componentProject(),
    catalog,
    {
      markingId: 'C',
      annotationId: 'A_C',
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId: 'row',
      rect,
      name: 'Parent',
    },
    approximateMeasurer,
  );
  for (let i = 1; i <= count; i += 1)
    p = addComponentMarking(
      p,
      catalog,
      {
        markingId: `T${i}`,
        annotationId: `A_T${i}`,
        containerId: 'I1',
        parentId: 'C',
        specId: SPEC_ID,
        typeId: 'text',
        rect: box(rect.x + i, rect.y + i, size.width, size.height),
        name: `T${i}`,
      },
      approximateMeasurer,
    );
  return p;
}

const SIZE = { width: 328, height: 200 };
const arrange = (p: Project, catalog: ComponentCatalog) =>
  arrangeMarking(p, catalog, 'C', approximateMeasurer);
const at = (p: Project, id: string): Rect => marking(p, id).rect;
const xs = (p: Project, n: number): number[] =>
  Array.from({ length: n }, (_, i) => at(p, `T${i + 1}`).x);
const ys = (p: Project, n: number): number[] =>
  Array.from({ length: n }, (_, i) => at(p, `T${i + 1}`).y);

describe('Arrange: grid keys of a slot (v5)', () => {
  const frame = box(100, 100, 328, 200);

  it('columnWidth 100 with gap 8 in 328: 3 tracks of 100, the fourth child on the next line', () => {
    const catalog = gridCatalog('row', { columnWidth: 100 }, SIZE);
    const { project } = arrange(withKids(catalog, frame, 4), catalog);
    expect(xs(project, 4)).toEqual([100, 208, 316, 100]);
    expect(ys(project, 4)).toEqual([100, 100, 100, 140]);
  });

  it('justifyTracks: space-between puts 14 between the tracks', () => {
    const catalog = gridCatalog(
      'row',
      {
        columnWidth: 100,
        justifyTracks: 'space-between',
      },
      SIZE,
    );
    const { project } = arrange(withKids(catalog, frame, 3), catalog);
    expect(xs(project, 3)).toEqual([100, 214, 328]);
  });

  it('justifyTracks: end and center move the tracks by the 12 left', () => {
    const end = gridCatalog('row', { columnWidth: 100, justifyTracks: 'end' }, SIZE);
    expect(xs(arrange(withKids(end, frame, 3), end).project, 3)).toEqual([112, 220, 328]);
    const center = gridCatalog(
      'row',
      { columnWidth: 100, justifyTracks: 'center' },
      SIZE,
    );
    expect(xs(arrange(withKids(center, frame, 3), center).project, 3)).toEqual([
      106, 214, 322,
    ]);
  });

  it('reverseLines puts the last flow line first, the children keeping their order in a line', () => {
    const catalog = gridCatalog('row', { columns: 2, reverseLines: true }, SIZE);
    const { project } = arrange(withKids(catalog, frame, 4), catalog);
    expect(ys(project, 4)).toEqual([140, 140, 100, 100]);
    expect(xs(project, 4)).toEqual([100, 268, 100, 268]);
  });

  it('a marking asking more than the slot has is not changed by the keys it does not use', () => {
    const catalog = gridCatalog('row', { columns: 2 }, SIZE);
    const { project } = arrange(withKids(catalog, frame, 4), catalog);
    expect(ys(project, 4)).toEqual([100, 100, 140, 140]);
  });
});

describe('Arrange: alignLines in a slot with wrap (v5)', () => {
  const frame = box(100, 100, 328, 200);
  const wrap = { type: 'row', wrap: 'wrap', lineGap: 12 };

  it('without it the two lines stack at the start', () => {
    const catalog = gridCatalog('row', wrap, SIZE);
    const { project } = arrange(withKids(catalog, frame, 4), catalog);
    expect(ys(project, 4)).toEqual([100, 100, 100, 152]);
  });

  it('center centers the two lines in the taller slot: 200 − 92 = 108 left, 54 above', () => {
    const catalog = gridCatalog('row', { ...wrap, alignLines: 'center' }, SIZE);
    const { project } = arrange(withKids(catalog, frame, 4), catalog);
    expect(ys(project, 4)).toEqual([154, 154, 154, 206]);
  });

  it('space-between puts the first line at the start and the last at the end', () => {
    const catalog = gridCatalog('row', { ...wrap, alignLines: 'space-between' }, SIZE);
    const { project } = arrange(withKids(catalog, frame, 4), catalog);
    expect(ys(project, 4)).toEqual([100, 100, 100, 260]);
  });
});

describe('maxLines in a slot', () => {
  const frame = box(100, 100, 328, 200);
  const wrap = { type: 'row', wrap: 'wrap', lineGap: 12, maxLines: 1 };

  it('keeps the rectangle of the children of line 2 and lays line 1 out', () => {
    const catalog = gridCatalog('row', wrap, SIZE);
    const p = withKids(catalog, frame, 4);
    const before = at(p, 'T4');
    const { project } = arrange(p, catalog);
    expect(xs(project, 3)).toEqual([100, 208, 316]);
    expect(at(project, 'T4')).toEqual(before);
  });

  it('does not draw them and warns `1 children outside maxLines: <slot>`', () => {
    const catalog = gridCatalog('row', wrap, SIZE);
    const { project } = arrange(withKids(catalog, frame, 4), catalog);
    const drawings = createDrawingCache()(project, catalog, approximateMeasurer, 0);
    const parent = drawings.get('C');
    expect(parent?.warnings.map((w) => w.text)).toContain(
      '1 children outside maxLines: slot',
    );
    expect(drawings.get('T4')?.hidden).toBe(true);
    expect(drawings.get('T1')?.hidden).toBeUndefined();
  });

  it('without maxLines every child is drawn and there is no warning', () => {
    const catalog = gridCatalog('row', { type: 'row', wrap: 'wrap', lineGap: 12 }, SIZE);
    const { project } = arrange(withKids(catalog, frame, 4), catalog);
    const drawings = createDrawingCache()(project, catalog, approximateMeasurer, 0);
    expect(drawings.get('T4')?.hidden).toBeUndefined();
    expect(
      drawings.get('C')?.warnings.some((w) => w.text.includes('outside maxLines')),
    ).toBe(false);
  });
});
