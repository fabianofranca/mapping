// A negative `gap` in a `row` that hugs, in the screen layout (`layoutScreen`, component formatVersion 4,
// stage #3131, FB4): `reverse` mirrors the children inside the hugged frame (floored at the largest child),
// not inside the shorter, unfloored span of the children.
import { describe, expect, it } from 'vitest';
import type { ComponentFile } from '../../../src/model/components/componentFormat';
import { approximateMeasurer } from '../../../src/model/components/instantiate';
import { layoutScreen, type LayoutNode } from '../../../src/model/components/layout';
import { loadLibrary } from '../../../src/model/components/library';

const component = (id: string, template: Record<string, unknown>, extra = {}) =>
  ({
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size: { width: 100, height: 40 },
    template: { type: 'frame', layout: { type: 'none' }, ...template },
    ...extra,
  }) as ComponentFile;

const hugRow = (id: string, reverse: boolean) =>
  component(
    id,
    {
      children: [
        {
          type: 'slot',
          anchors: { left: 0, right: 0, top: 0, bottom: 0 },
          layout: { type: 'row', gap: { $field: 'gap', default: 0 }, reverse },
        },
      ],
    },
    { sizing: { width: 'hug', height: 'hug' } },
  );

const COMPONENTS: ComponentFile[] = [
  component('fixed', {}),
  hugRow('row', false),
  hugRow('row-reverse', true),
];

const library = loadLibrary([
  {
    path: 'spec.json',
    text: JSON.stringify({
      format: 'mapping-spec',
      formatVersion: 4,
      id: 'negative-gap-screen',
      name: 'Negative gap',
      layers: [
        {
          id: 'ui',
          name: 'UI',
          color: '#1E88E5',
          annotationTypes: COMPONENTS.map((c) => ({
            id: c.id,
            name: c.id,
            component: `components/${c.id}.json`,
            fields: [],
          })),
        },
      ],
    }),
  },
  ...COMPONENTS.map((c) => ({
    path: `components/${c.id}.json`,
    text: JSON.stringify(c),
  })),
]);

function run(values: LayoutNode['values'], typeId = 'row') {
  const kids = ['a', 'b', 'c'].map((id): LayoutNode => ({
    id,
    typeId: 'fixed',
    values: {},
    children: [],
  }));
  const result = layoutScreen(
    {
      id: 's',
      name: 'Screen',
      width: 300,
      height: 200,
      background: '#FFF',
      roots: [{ node: { id: 'r', typeId, values, children: kids } }],
    },
    library,
    approximateMeasurer,
  );
  const box = (id: string) => {
    const instance = result.screen.instances.find((i) => i.id === id);
    if (!instance) throw new Error(`no instance ${id}`);
    return instance.box;
  };
  return { box, warnings: result.warnings };
}

describe('layoutScreen: a hug row with a gap that overlaps more than its largest child', () => {
  // Three children of 100: the span is 300 − 220 = 80, the hug is floored at 100.
  it('hugs the largest child', () => {
    const { box, warnings } = run({ gap: -110 });
    expect(library.problems).toEqual([]);
    expect(warnings).toEqual([]);
    expect(box('r').width).toBe(100);
    expect(['a', 'b', 'c'].map((id) => box(id).x)).toEqual([0, -10, -20]);
  });

  it('reverse mirrors the children inside the 100 px frame', () => {
    const { box } = run({ gap: -110 }, 'row-reverse');
    expect(box('r').width).toBe(100);
    expect(['a', 'b', 'c'].map((id) => box(id).x)).toEqual([0, 10, 20]);
  });
});
