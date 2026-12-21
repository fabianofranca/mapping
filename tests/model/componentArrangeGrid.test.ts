// Arrange (`arrangeMarking`) writes the children into the cells of a grid slot (decision 15 of #1078).
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  approximateMeasurer,
  arrangeMarking,
  componentPlacement,
  setContainerDensity,
  setChildLayout,
  setFieldValue,
  type ComponentCatalog,
  type Project,
  type Rect,
} from '../../src/model';
import { SPEC_ID, componentProject } from './componentFixtures';
import { gridCatalog } from './gridFixtures';
import { expectValid, marking } from './fixtures';

const box = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

function withKids(
  catalog: ComponentCatalog,
  rect: Rect,
  kids: Rect[],
  typeId = 'row',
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
      typeId,
      rect,
      name: 'Grid',
    },
    approximateMeasurer,
  );
  kids.forEach((kid, i) => {
    p = addComponentMarking(
      p,
      catalog,
      {
        markingId: `T${i + 1}`,
        annotationId: `A_T${i + 1}`,
        containerId: 'I1',
        parentId: 'C',
        specId: SPEC_ID,
        typeId: 'text',
        rect: kid,
        name: `T${i + 1}`,
      },
      approximateMeasurer,
    );
  });
  return p;
}

const kidAt = (i: number) => box(100 + i, 100 + i, 100, 40);

describe('arrangeMarking: grid slot', () => {
  it('writes the children into the cells: 3 columns, 7 children', () => {
    const catalog = gridCatalog('row', { columns: 3 }, { width: 340, height: 400 });
    const kids = Array.from({ length: 7 }, (_, i) => kidAt(i));
    const p = withKids(catalog, box(100, 100, 340, 400), kids);
    const { project, warnings } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    // track: (340 - 16) / 3 = 108; step 116; children of 100 × 40, no lineGap.
    const at = (i: number) => {
      const { x, y } = marking(project, `T${i + 1}`).rect;
      return [x, y];
    };
    expect(Array.from({ length: 7 }, (_, i) => at(i))).toEqual([
      [100, 100],
      [216, 100],
      [332, 100],
      [100, 140],
      [216, 140],
      [332, 140],
      [100, 180],
    ]);
    expect(warnings).toEqual([]);
    expectValid(project);
  });

  it('padding, lineGap and justify center apply', () => {
    const catalog = gridCatalog(
      'row',
      { columns: 2, lineGap: 10, justify: 'center' },
      { width: 300, height: 300 },
    );
    let p = withKids(catalog, box(100, 100, 300, 300), [kidAt(0), kidAt(1), kidAt(2)]);
    p = setFieldValue(p, 'A_C', 'padding', 4);
    const { project } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    // content 292, track (292 - 8) / 2 = 142; the child of 100 centers: +21.
    expect(marking(project, 'T1').rect).toEqual(box(125, 104, 100, 40));
    expect(marking(project, 'T2').rect).toEqual(box(275, 104, 100, 40));
    expect(marking(project, 'T3').rect).toEqual(box(125, 154, 100, 40));
  });

  it('rows: 2 fills columns', () => {
    const catalog = gridCatalog('row', { rows: 2 }, { width: 300, height: 200 });
    const p = withKids(catalog, box(100, 100, 300, 200), [kidAt(0), kidAt(1), kidAt(2)]);
    const { project } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    // track (row): (200 - 8) / 2 = 96, step 104; columns of width 100.
    expect(marking(project, 'T1').rect).toEqual(box(100, 100, 100, 40));
    expect(marking(project, 'T2').rect).toEqual(box(100, 204, 100, 40));
    expect(marking(project, 'T3').rect).toEqual(box(200, 100, 100, 40));
  });

  it('reverse puts the last child in the first cell', () => {
    const catalog = gridCatalog(
      'row',
      { columns: 2, reverse: true },
      { width: 340, height: 200 },
    );
    const p = withKids(catalog, box(100, 100, 340, 200), [kidAt(0), kidAt(1), kidAt(2)]);
    const { project } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    expect(marking(project, 'T3').rect.x).toBe(100);
    expect(marking(project, 'T3').rect.y).toBe(100);
    expect(marking(project, 'T1').rect.y).toBe(140);
  });

  it('a hug container hugs the grid (columns by the largest child, rows summed)', () => {
    const catalog = gridCatalog(
      'rowhug',
      { columns: 2, lineGap: 4 },
      { width: 200, height: 60 },
    );
    const kids = [0, 1, 2, 3].map(kidAt);
    const p = withKids(catalog, box(100, 100, 200, 60), kids, 'rowhug');
    const { project } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    // 2 × 100 + 8 of width; 2 rows of 40 + 4 of height.
    expect(marking(project, 'C').rect).toEqual(box(100, 100, 208, 84));
    expect(marking(project, 'T4').rect).toEqual(box(208, 144, 100, 40));
  });

  it('minColumnWidth: the hug measures with the slot space', () => {
    const catalog = gridCatalog(
      'row',
      { minColumnWidth: 100 },
      { width: 340, height: 300 },
    );
    const kids = [0, 1, 2, 3].map(kidAt);
    const p = withKids(catalog, box(100, 100, 340, 300), kids);
    const { project } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    // floor((340 + 8) / 108) = 3 columns of 108.
    expect(marking(project, 'T3').rect.x).toBe(332);
    expect(marking(project, 'T4').rect).toEqual(box(100, 140, 100, 40));
  });

  it('minColumnWidth with hug height: the columns come from the slot width', () => {
    const catalog = gridCatalog(
      'columnstretch',
      { minColumnWidth: 100, lineGap: 2 },
      { width: 340, height: 300 },
      // The width is the 340 the columns are counted in (a `fill` width would take the room to the image's edge).
      { width: 340, height: 'hug' },
    );
    const kids = [0, 1, 2, 3].map(kidAt);
    const p = withKids(catalog, box(100, 100, 340, 300), kids, 'columnstretch');
    const { project } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    // 3 columns: 2 rows of 40 + lineGap 2 (and not 4 rows in a single column).
    expect(marking(project, 'C').rect).toEqual(box(100, 100, 340, 82));
    expect(marking(project, 'T4').rect).toEqual(box(100, 142, 100, 40));
  });
});

describe('arrangeMarking: grid slot with a track list (DX6, decisions 21 to 24 of #1903)', () => {
  it('a list row: a 100 px column, then two 1fr columns', () => {
    const catalog = gridCatalog(
      'row',
      {
        columns: [100, '1fr', '1fr'],
        justify: 'stretch',
      },
      { width: 332, height: 300 },
    );
    const kids = Array.from({ length: 5 }, (_, i) => kidAt(i));
    const p = withKids(catalog, box(100, 100, 332, 300), kids);
    const { project, warnings } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    // free = 332 − 100 − 16 = 216 → 108 each; starts 0, 108, 224.
    const at = (i: number) => marking(project, `T${i + 1}`).rect;
    expect(at(0)).toEqual(box(100, 100, 100, 40));
    expect(at(1)).toEqual(box(208, 100, 108, 40));
    expect(at(2)).toEqual(box(324, 100, 108, 40));
    expect(at(3)).toEqual(box(100, 140, 100, 40));
    expect(at(4)).toEqual(box(208, 140, 108, 40));
    expect(warnings).toEqual([]);
    expectValid(project);
  });

  it('a hug track measures the child markings placed in it', () => {
    const catalog = gridCatalog(
      'row',
      { columns: ['hug', '1fr'] },
      { width: 300, height: 300 },
    );
    const p = withKids(catalog, box(100, 100, 300, 300), [
      box(100, 100, 60, 40),
      box(170, 100, 100, 40),
      box(100, 140, 90, 40),
    ]);
    const { project } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    // Every child is the 100 × 40 of its component (decision 1 of #3136): hug = 100; the second column
    // starts at 100 + 8.
    expect(marking(project, 'T2').rect.x).toBe(208);
    expect(marking(project, 'T3').rect).toEqual(box(100, 140, 100, 40));
  });

  it('rows as a list: the tracks are the lines', () => {
    const catalog = gridCatalog(
      'row',
      { rows: [40, '1fr'] },
      { width: 300, height: 200 },
    );
    const p = withKids(catalog, box(100, 100, 300, 200), [kidAt(0), kidAt(1), kidAt(2)]);
    const { project } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    expect(marking(project, 'T1').rect).toEqual(box(100, 100, 100, 40));
    expect(marking(project, 'T2').rect).toEqual(box(100, 148, 100, 40));
    expect(marking(project, 'T3').rect).toEqual(box(200, 100, 100, 40));
  });

  it('a hug container hugs px + hug tracks + gaps; with fr, the largest need ÷ n × the fr total', () => {
    const noFr = gridCatalog(
      'rowhug',
      { columns: [60, 'hug'], lineGap: 4 },
      { width: 200, height: 60 },
    );
    const kids = [box(100, 100, 60, 40), box(170, 100, 70, 40)];
    const a = withKids(noFr, box(100, 100, 200, 60), kids, 'rowhug');
    expect(
      marking(arrangeMarking(a, noFr, 'C', approximateMeasurer).project, 'C').rect,
    ).toEqual(box(100, 100, 60 + 8 + 100, 40));
    const withFr = gridCatalog(
      'rowhug',
      { columns: [60, '1fr', '2fr'] },
      { width: 400, height: 60 },
    );
    const b = withKids(
      withFr,
      box(100, 100, 400, 60),
      [box(100, 100, 60, 40), box(170, 100, 80, 40), box(260, 100, 120, 40)],
      'rowhug',
    );
    // The children are 100 wide (decision 1 of #3136): max(100 / 1, 100 / 2) = 100 → 300; 60 + 300 + 16.
    expect(
      marking(arrangeMarking(b, withFr, 'C', approximateMeasurer).project, 'C').rect
        .width,
    ).toBe(376);
  });

  it('the px tracks scale with the container density, like gap and padding', () => {
    const catalog = gridCatalog('row', { columns: [100, '1fr'] });
    const build = (density: number, k: number): Project => {
      const base = setContainerDensity(componentProject(), 'I1', density);
      return withKidsOn(base, catalog, box(40 * k, 40 * k, 300 * k, 100 * k), [
        box(40 * k, 40 * k, 100 * k, 40 * k),
        box(160 * k, 40 * k, 100 * k, 40 * k),
      ]);
    };
    const one = arrangeMarking(build(1, 1), catalog, 'C', approximateMeasurer).project;
    const two = arrangeMarking(build(2, 2), catalog, 'C', approximateMeasurer).project;
    // 1x: the second track starts at 100 + 8; 2x: everything doubles, the px track included.
    expect(marking(one, 'T2').rect.x).toBe(40 + 108);
    expect(marking(two, 'T2').rect.x).toBe(80 + 216);
  });

  it('columnWidth scales with the container density: the same tracks at 2x', () => {
    const catalog = gridCatalog('row', { columnWidth: 100 }, { width: 328, height: 100 });
    const build = (density: number, k: number): Project => {
      const base = setContainerDensity(componentProject(), 'I1', density);
      return withKidsOn(base, catalog, box(40 * k, 40 * k, 328 * k, 100 * k), [
        box(40 * k, 40 * k, 100 * k, 40 * k),
        box(160 * k, 40 * k, 100 * k, 40 * k),
        box(280 * k, 40 * k, 100 * k, 40 * k),
        box(300 * k, 90 * k, 100 * k, 40 * k),
      ]);
    };
    const xs = (p: Project) =>
      ['T1', 'T2', 'T3', 'T4'].map((id) => marking(p, id).rect.x);
    const one = arrangeMarking(build(1, 1), catalog, 'C', approximateMeasurer).project;
    const two = arrangeMarking(build(2, 2), catalog, 'C', approximateMeasurer).project;
    expect(xs(one)).toEqual([40, 148, 256, 40]);
    expect(xs(two)).toEqual([80, 296, 512, 80]);
  });

  it('a new child goes to the next flow line when columnWidth tracks fill the line, at density 2 too', () => {
    const catalog = gridCatalog('row', { columnWidth: 100 }, { width: 328, height: 200 });
    const base = setContainerDensity(componentProject(), 'I1', 2);
    const p = withKidsOn(base, catalog, box(80, 80, 656, 400), [
      box(80, 80, 200, 80),
      box(296, 80, 200, 80),
      box(512, 80, 200, 80),
    ]);
    const next = componentPlacement(
      p,
      catalog,
      { containerId: 'I1', parentId: 'C', specId: SPEC_ID, typeId: 'text' },
      approximateMeasurer,
    );
    // 3 tracks of 200 px fill the 656 px line: the fourth child starts the second line.
    expect(next.x).toBe(80);
    expect(next.y).toBeGreaterThanOrEqual(80 + 80);
  });
});

function withKidsOn(base: Project, catalog: ComponentCatalog, rect: Rect, kids: Rect[]) {
  let p = addComponentMarking(
    base,
    catalog,
    {
      markingId: 'C',
      annotationId: 'A_C',
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId: 'row',
      rect,
      name: 'Grid',
    },
    approximateMeasurer,
  );
  kids.forEach((kid, i) => {
    p = addComponentMarking(
      p,
      catalog,
      {
        markingId: `T${i + 1}`,
        annotationId: `A_T${i + 1}`,
        containerId: 'I1',
        parentId: 'C',
        specId: SPEC_ID,
        typeId: 'text',
        rect: kid,
        name: `T${i + 1}`,
      },
      approximateMeasurer,
    );
  });
  return p;
}

describe('arrangeMarking: the marking’s own span in a grid slot (decision 20 of #5491)', () => {
  it('a span in a track list covers the tracks and the gap between them', () => {
    const catalog = gridCatalog(
      'row',
      { columns: [100, '1fr', '1fr'], justify: 'stretch' },
      { width: 332, height: 300 },
    );
    let p = withKids(catalog, box(100, 100, 332, 300), [kidAt(0), kidAt(1), kidAt(2)]);
    p = setChildLayout(p, 'T2', { span: 2 });
    const { project } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    const at = (i: number) => marking(project, `T${i}`).rect;
    // T1 takes the 100 px track; T2 spans the two 1fr tracks (108 + 8 + 108); T3 goes to the next line.
    expect(at(1)).toEqual(box(100, 100, 100, 40));
    expect(at(2)).toEqual(box(208, 100, 224, 40));
    expect(at(3)).toEqual(box(100, 140, 100, 40));
  });

  it('a span wider than the tracks is the whole line', () => {
    const catalog = gridCatalog(
      'row',
      { columns: 3, justify: 'stretch' },
      { width: 340, height: 400 },
    );
    let p = withKids(catalog, box(100, 100, 340, 400), [kidAt(0), kidAt(1)]);
    p = setChildLayout(p, 'T1', { span: 9 });
    const { project } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    expect(marking(project, 'T1').rect).toEqual(box(100, 100, 340, 40));
    expect(marking(project, 'T2').rect.y).toBe(140);
  });
});
