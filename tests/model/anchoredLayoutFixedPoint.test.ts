import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  fitToMaterialization,
  layoutTrees,
  setMarkingAnchor,
  type Project,
  type Rect,
} from '../../src/model';
import {
  addSized,
  libraryWith,
  rectOf,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';

// CL2, 4.8 and P1 (stage #3136): the layout measures an anchored marking with the anchor read at the rectangle it
// has, and the snap moves it afterwards. A marking whose size depends on its anchor's position (a tooltip whose caret
// moves) was left at the size of the position before the snap, which `fit_marking` then disagreed with.

const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** A `label` that carries an anchor and a child that is 168 wide while the anchor is far (x over 200) and 149 once it is near (the caret's case). */
function tipLibrary(): SizeLibrary {
  return libraryWith({
    label: (component) => ({
      ...component,
      anchor: { side: 'top', align: 'center', offset: { main: 8, cross: 0 } },
      template: {
        type: 'frame',
        layout: { type: 'column' },
        children: [
          {
            type: 'rect',
            name: 'reach',
            width: { $if: { $gt: [{ $field: '$anchor.x' }, 200] }, then: 168, else: 149 },
            height: 20,
            fill: '#000000',
          },
        ],
      },
    }),
  });
}

function anchoredTip(lib: SizeLibrary): Project {
  let p = addSized(lib, lib.base, 'T', 'sized', r(300, 150, 100, 60));
  p = addSized(lib, p, 'TIP', 'label', r(20, 500, 10, 10));
  p = layoutTrees(p, lib.catalog, approximateMeasurer).project;
  return layoutTrees(
    setMarkingAnchor(p, 'TIP', { to: 'T', side: 'top', align: 'center' }),
    lib.catalog,
    approximateMeasurer,
  ).project;
}

describe('an anchored marking whose size depends on its position', () => {
  it('is left at its materialization by the layout that anchors it (4.8)', () => {
    const lib = tipLibrary();
    const anchored = anchoredTip(lib);
    const fitted = fitToMaterialization(
      anchored,
      lib.catalog,
      'TIP',
      approximateMeasurer,
    );
    expect(rectOf(fitted.project, 'TIP')).toEqual(rectOf(anchored, 'TIP'));
    expect(fitted.project).toBe(anchored);
  });

  it('keeps the layout idempotent after the snap (P1)', () => {
    const lib = tipLibrary();
    const anchored = anchoredTip(lib);
    const again = layoutTrees(anchored, lib.catalog, approximateMeasurer).project;
    expect(again).toBe(anchored);
  });
});
