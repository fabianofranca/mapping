// A4 of #5491 (decision 22): a screen instance gets `$sibling.*` from its parent's children list, the way a marking
// does: the children of one slot, in list order. A root has none.
import { describe, expect, it } from 'vitest';
import { approximateMeasurer } from '../../../src/model/components/instantiate';
import { type LayoutNode, layoutScreen } from '../../../src/model/components/layout';
import { loadLibrary } from '../../../src/model/components/library';

const base = {
  format: 'mapping-component',
  formatVersion: 5,
  size: { width: 100, height: 20 },
};

/** Its width is 20 on the first, 40 on the second, 60 on the third; a root (no siblings) takes the `default` 100. */
const ITEM = {
  ...base,
  id: 'item',
  name: 'item',
  sizing: {
    width: {
      $switch: '$sibling.index',
      cases: { '0': 20, '1': 40, '2': 60 },
      default: 100,
    },
  },
  template: { type: 'frame', layout: { type: 'none' } },
};

const ROW = {
  ...base,
  id: 'row',
  name: 'row',
  size: { width: 300, height: 40 },
  template: {
    type: 'frame',
    layout: { type: 'none' },
    children: [
      {
        type: 'slot',
        id: 'a',
        anchors: { left: 0, right: 0, top: 0, bottom: 0 },
        layout: { type: 'row' },
      },
      {
        type: 'slot',
        id: 'b',
        anchors: { left: 0, right: 0, top: 0, bottom: 0 },
        layout: { type: 'row' },
      },
    ],
  },
};

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: 'sib',
  name: 'Sib',
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#1E88E5',
      annotationTypes: [ITEM, ROW].map((c) => ({
        id: c.id,
        name: c.id,
        component: `components/${c.id}.json`,
        fields: [],
      })),
    },
  ],
};

const library = loadLibrary([
  { path: 'spec.json', text: JSON.stringify(SPEC) },
  ...[ITEM, ROW].map((c) => ({
    path: `components/${c.id}.json`,
    text: JSON.stringify(c),
  })),
]);

const item = (id: string, slot?: string): LayoutNode => ({
  id,
  typeId: 'item',
  values: {},
  children: [],
  ...(slot === undefined ? {} : { slot }),
});

function widths(roots: LayoutNode[]): Record<string, number> {
  const result = layoutScreen(
    {
      id: 's',
      name: 'S',
      width: 400,
      height: 300,
      background: '#FFF',
      roots: roots.map((node) => ({ node })),
    },
    library,
    approximateMeasurer,
  );
  return Object.fromEntries(result.screen.instances.map((i) => [i.id, i.box.width]));
}

describe('$sibling.* on a screen instance', () => {
  it('the test library loads', () => {
    expect(library.problems).toEqual([]);
  });

  it('numbers the children of one slot in list order and counts another slot apart', () => {
    const row: LayoutNode = {
      id: 'r',
      typeId: 'row',
      values: {},
      children: [item('i0', 'a'), item('i1', 'a'), item('i2', 'a'), item('j0', 'b')],
    };
    expect(widths([row])).toMatchObject({ i0: 20, i1: 40, i2: 60, j0: 20 });
  });

  it('a root has no siblings: the `default` applies', () => {
    expect(widths([item('x')])).toMatchObject({ x: 100 });
  });
});
