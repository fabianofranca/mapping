// Arrange reads the marking's own `align`, `justify`, `weight` and `span` (stage #5491, phase A2, decision 20).
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  approximateMeasurer,
  arrangeMarking,
  setChildLayout,
  type ChildLayoutPatch,
  type ComponentCatalog,
  type Project,
  type Rect,
} from '../../src/model';
import { COMPONENTS, SPEC_ID, componentProject, testCatalog } from './componentFixtures';
import { gridCatalog } from './gridFixtures';
import { marking } from './fixtures';
import { createProjectStore } from '../../src/store/history';
import { createLayoutHook } from '../../src/store/layoutHook';
import { createProjectActions } from '../../src/store/project';

const box = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** A container `typeId` at `rect` with `count` text children (100 × 40 each), each with its own layout keys. */
function withKids(
  catalog: ComponentCatalog,
  typeId: string,
  rect: Rect,
  own: readonly ChildLayoutPatch[],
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
      name: 'Parent',
    },
    approximateMeasurer,
  );
  own.forEach((patch, i) => {
    const id = `T${i + 1}`;
    p = addComponentMarking(
      p,
      catalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId: 'I1',
        parentId: 'C',
        specId: SPEC_ID,
        typeId: 'text',
        rect: box(rect.x + i, rect.y + i, 100, 40),
        name: id,
      },
      approximateMeasurer,
    );
    p = setChildLayout(p, id, patch);
  });
  return p;
}

const arrange = (p: Project, catalog: ComponentCatalog) =>
  arrangeMarking(p, catalog, 'C', approximateMeasurer);
const at = (p: Project, id: string): Rect => marking(p, id).rect;

describe('arrangeMarking: the child’s own align, justify, weight and span', () => {
  it('align: end in a row slot with align start sits at the end of the cross axis', () => {
    const catalog = testCatalog();
    const p = withKids(catalog, 'row', box(100, 100, 300, 100), [{ align: 'end' }, {}]);
    const { project, warnings } = arrange(p, catalog);
    expect(at(project, 'T1')).toEqual(box(100, 160, 100, 40));
    expect(at(project, 'T2')).toEqual(box(208, 100, 100, 40));
    expect(warnings).toEqual([]);
    expect(arrange(project, catalog).project).toBe(project);
  });

  it('align: stretch takes the cross axis of the row', () => {
    const catalog = testCatalog();
    const p = withKids(catalog, 'row', box(100, 100, 300, 100), [{ align: 'stretch' }]);
    expect(at(arrange(p, catalog).project, 'T1')).toEqual(box(100, 100, 100, 100));
  });

  it('align and justify center in a plain none slot center the child in the slot box', () => {
    const catalog = testCatalog();
    const p = withKids(catalog, 'box', box(100, 100, 300, 200), [
      { align: 'center', justify: 'center' },
    ]);
    const { project, warnings } = arrange(p, catalog);
    expect(at(project, 'T1')).toEqual(box(200, 180, 100, 40));
    expect(warnings).toEqual([]);
    expect(arrange(project, catalog).project).toBe(project);
  });

  it('a none slot places an aligned axis and keeps the offset on the other', () => {
    const catalog = testCatalog();
    const p = withKids(catalog, 'box', box(100, 100, 300, 200), [{ justify: 'end' }]);
    // T1 starts at the box's offset (0, 0) (plus 0 here): only x is placed.
    expect(at(arrange(p, catalog).project, 'T1')).toEqual(box(300, 100, 100, 40));
  });

  it('a centered child in a none slot lands on a whole pixel', () => {
    const catalog = testCatalog();
    const p = withKids(catalog, 'box', box(100, 100, 301, 200), [{ justify: 'center' }]);
    expect(Number.isInteger(at(arrange(p, catalog).project, 'T1').x)).toBe(true);
  });

  it('a child with its own align leaves the baseline alignment', () => {
    const catalog = testCatalog({
      ...COMPONENTS,
      row: {
        ...COMPONENTS.row!,
        formatVersion: 4,
        template: JSON.parse(
          JSON.stringify(COMPONENTS.row!.template).replace(
            '"align":"start"',
            '"align":"baseline"',
          ),
        ),
      },
    });
    const plain = withKids(catalog, 'row', box(100, 100, 300, 100), [{}, {}]);
    const own = withKids(catalog, 'row', box(100, 100, 300, 100), [{}, { align: 'end' }]);
    const a = arrange(plain, catalog).project;
    const b = arrange(own, catalog).project;
    expect(at(b, 'T1')).toEqual(at(a, 'T1'));
    expect(at(b, 'T2').y).toBe(160);
  });

  it('weight 2 beside weight 1 shares 2:1', () => {
    const catalog = testCatalog();
    const p = withKids(catalog, 'row', box(100, 100, 300, 100), [
      { weight: 1 },
      { weight: 2 },
    ]);
    const { project } = arrange(p, catalog);
    const [a, b] = [at(project, 'T1'), at(project, 'T2')];
    // 300 − gap 8 = 292 → 97.33 and 194.67 (rounded by edges).
    expect(a.width + b.width).toBe(292);
    expect(Math.abs(b.width - 2 * a.width)).toBeLessThanOrEqual(2);
  });

  it('the marking’s weight beats the component’s root weight', () => {
    const catalog = testCatalog({
      ...COMPONENTS,
      text: { ...COMPONENTS.text, formatVersion: 4, weight: 5 },
    });
    const p = withKids(catalog, 'row', box(100, 100, 300, 100), [
      { weight: 1 },
      { weight: 2 },
    ]);
    const { project } = arrange(p, catalog);
    const [a, b] = [at(project, 'T1'), at(project, 'T2')];
    expect(Math.abs(b.width - 2 * a.width)).toBeLessThanOrEqual(2);
  });

  it('span: 2 in a 3-column grid slot takes two tracks plus the gap', () => {
    const catalog = gridCatalog(
      'row',
      { columns: 3, justify: 'stretch' },
      { width: 340, height: 400 },
    );
    const p = withKids(catalog, 'row', box(100, 100, 340, 400), [{ span: 2 }, {}, {}]);
    const { project, warnings } = arrange(p, catalog);
    // track (340 − 16) / 3 = 108; a span of 2 is 108 + 8 + 108.
    expect(at(project, 'T1')).toEqual(box(100, 100, 224, 40));
    expect(at(project, 'T2')).toEqual(box(332, 100, 108, 40));
    expect(at(project, 'T3')).toEqual(box(100, 140, 108, 40));
    expect(warnings).toEqual([]);
    expect(arrange(project, catalog).project).toBe(project);
  });

  it('a weight in a grid slot changes nothing', () => {
    const catalog = gridCatalog(
      'row',
      { columns: 3, justify: 'stretch' },
      { width: 340, height: 400 },
    );
    const plain = withKids(catalog, 'row', box(100, 100, 340, 400), [{}, {}, {}]);
    const weighted = withKids(catalog, 'row', box(100, 100, 340, 400), [
      { weight: 3 },
      {},
      {},
    ]);
    const a = arrange(plain, catalog).project;
    const b = arrange(weighted, catalog).project;
    for (const id of ['T1', 'T2', 'T3']) expect(at(b, id)).toEqual(at(a, id));
  });
});

describe('a change to the child’s own layout', () => {
  it('lays the tree out in the same undo entry', () => {
    const catalog = testCatalog();
    const store = createProjectStore({
      now: () => '2026-10-01T00:00:00.000Z',
      layout: createLayoutHook({
        catalog: () => catalog,
        measure: () => approximateMeasurer,
      }),
    });
    let n = 0;
    const actions = createProjectActions(store, {
      newId: () => `N${++n}`,
      components: () => catalog,
      measure: () => approximateMeasurer,
    });
    const p = arrange(
      withKids(catalog, 'row', box(100, 100, 300, 100), [{}]),
      catalog,
    ).project;
    store.load(p);
    expect(actions.setChildLayout('T1', { align: 'end' }).ok).toBe(true);
    const now = store.project.value as Project;
    expect(at(now, 'T1')).toEqual(box(100, 160, 100, 40));
    expect(marking(now, 'T1').align).toBe('end');
    expect(store.undo()).toBe(true);
    expect(store.canUndo.value).toBe(false);
    const back = store.project.value as Project;
    expect(at(back, 'T1')).toEqual(box(100, 100, 100, 40));
    expect(marking(back, 'T1').align).toBeUndefined();
  });
});
