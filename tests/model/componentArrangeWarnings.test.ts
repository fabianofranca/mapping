// C1 (#5334, decision 21 of #4002): the engine's warnings of `instantiate` reach the arrangement result,
// also for the instances whose box is only read to place children (a control reserving an icon box).
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  approximateMeasurer,
  arrangeMarking,
  type Rect,
} from '../../src/model';
import { COMPONENTS, SPEC_ID, componentProject, testCatalog } from './componentFixtures';

const box = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

const withSlot = (slot: boolean) => ({
  format: 'mapping-component',
  formatVersion: 4,
  id: 'text',
  name: 'text',
  size: { width: 200, height: 48 },
  template: {
    type: 'frame',
    layout: { type: 'row', gap: 8, align: 'center' },
    fill: '#EEEEEE',
    children: [
      { type: 'icon', name: 'cloud', width: 24, height: 24 },
      ...(slot ? [{ type: 'slot', layout: { type: 'row', gap: 4 } }] : []),
    ],
  },
});

describe('arrangeMarking: engine warnings', () => {
  it.each([true, false])('an unknown icon warns (control with a slot: %s)', (slot) => {
    const catalog = testCatalog({ ...COMPONENTS, text: withSlot(slot) });
    let p = componentProject();
    p = addComponentMarking(
      p,
      catalog,
      {
        markingId: 'C',
        annotationId: 'A_C',
        containerId: 'I1',
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
        rect: box(100, 100, 200, 48),
      },
      approximateMeasurer,
    );
    const { warnings } = arrangeMarking(p, catalog, 'C', approximateMeasurer);
    expect(warnings.map((w) => w.text).join('\n')).toContain('unknown icon: cloud');
  });
});
