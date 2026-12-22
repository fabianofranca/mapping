// WF2 of #5622 (decision 14): `layoutScreen` reads the component root's `weight` + `weightFill` pair.
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_FORMAT_VERSION_WEIGHT_FILL,
  type ComponentFile,
} from '../../../src/model/components/componentFormat';
import { approximateMeasurer } from '../../../src/model/components/instantiate';
import { type LayoutNode, layoutScreen } from '../../../src/model/components/layout';
import { loadLibrary } from '../../../src/model/components/library';

type Raw = Record<string, unknown>;

const comp = (id: string, root: Raw, template: Raw = {}): ComponentFile =>
  ({
    format: 'mapping-component',
    formatVersion: COMPONENT_FORMAT_VERSION_WEIGHT_FILL,
    id,
    name: id,
    size: { width: 10, height: 10 },
    ...root,
    template: { type: 'frame', layout: { type: 'none' }, ...template },
  }) as unknown as ComponentFile;

const content = { children: [{ type: 'rect', width: 120, height: 10 }] };
const slot = (type: 'row' | 'column', gap: number, justify = 'start'): Raw => ({
  children: [
    {
      type: 'slot',
      anchors: { left: 0, right: 0, top: 0, bottom: 0 },
      layout: { type, gap, justify },
    },
  ],
});

const components = [
  comp('row', { sizing: { width: 'fill', height: 40 } }, slot('row', 8)),
  comp(
    'row-sb',
    { sizing: { width: 'fill', height: 40 } },
    slot('row', 0, 'space-between'),
  ),
  comp('col', { sizing: { width: 40, height: 'fill' } }, slot('column', 8)),
  comp('small', { sizing: { width: 24, height: 24 } }),
  comp(
    'no-fill',
    { sizing: { width: 'hug', height: 20 }, weight: 1, weightFill: false },
    content,
  ),
  comp(
    'fill-true',
    { sizing: { width: 'hug', height: 20 }, weight: 1, weightFill: true },
    content,
  ),
  comp('plain', { sizing: { width: 'hug', height: 20 }, weight: 1 }, content),
  comp(
    'tall',
    { sizing: { width: 40, height: 'hug' }, weight: 1, weightFill: false },
    {
      children: [{ type: 'rect', width: 40, height: 50 }],
    },
  ),
  comp(
    'capped',
    {
      sizing: { width: 'hug', height: 20 },
      weight: 1,
      weightFill: false,
      minSize: { width: 48, height: 1 },
      size: { width: 60, height: 10 },
    },
    {
      children: [{ type: 'rect', width: 20, height: 10 }],
    },
  ),
];

const library = loadLibrary([
  {
    path: 'spec.json',
    text: JSON.stringify({
      format: 'mapping-spec',
      formatVersion: 4,
      id: 'wf',
      name: 'WF',
      layers: [
        {
          id: 'ui',
          name: 'UI',
          color: '#1E88E5',
          annotationTypes: components.map((c) => ({
            id: c.id,
            name: c.id,
            component: `components/${c.id}.json`,
            fields: [],
          })),
        },
      ],
    }),
  },
  ...components.map((c) => ({
    path: `components/${c.id}.json`,
    text: JSON.stringify(c),
  })),
]);

const node = (
  id: string,
  typeId: string,
  children: readonly LayoutNode[] = [],
): LayoutNode => ({
  id,
  typeId,
  values: {},
  children,
});
const run = (root: LayoutNode) => {
  const { screen } = layoutScreen(
    {
      id: 's',
      name: 'S',
      width: 200,
      height: 300,
      background: '#FFF',
      roots: [{ node: root }],
    },
    library,
    approximateMeasurer,
  );
  return (id: string) => {
    const found = screen.instances.find((i) => i.id === id);
    if (!found) throw new Error(`no instance ${id}`);
    return found.box;
  };
};

describe('layoutScreen reads the root weightFill', () => {
  it('the library loads', () => {
    expect(library.problems).toEqual([]);
  });

  it('root weight 1, weightFill false in a row of 200: it takes its content, the next sits after it', () => {
    const box = run(node('r', 'row', [node('a', 'no-fill'), node('s', 'small')]));
    expect(box('a').width).toBe(120);
    expect(box('s').x).toBe(128);
  });

  it('weightFill true takes the share', () => {
    const box = run(node('r', 'row', [node('a', 'fill-true'), node('s', 'small')]));
    expect(box('a').width).toBe(168);
    expect(box('s').x).toBe(176);
  });

  it('a root weight without weightFill is as before (the share)', () => {
    const box = run(node('r', 'row', [node('a', 'plain'), node('s', 'small')]));
    expect(box('a').width).toBe(168);
  });

  it('the leftover is not given to a sibling: it stays for the justify', () => {
    const box = run(node('r', 'row-sb', [node('a', 'no-fill'), node('b', 'no-fill')]));
    expect(box('a').width).toBe(100);
    expect(box('b').width).toBe(100);
    const sb = run(node('r', 'row-sb', [node('a', 'no-fill'), node('s', 'small')]));
    expect(sb('a').width).toBe(120);
    expect(sb('s').x).toBe(176);
  });

  it('in a column it takes its content height', () => {
    const box = run(node('c', 'col', [node('a', 'tall'), node('s', 'small')]));
    expect(box('a').height).toBe(50);
    expect(box('s').y).toBe(58);
  });

  it('the floor applies when there is room', () => {
    const box = run(node('r', 'row', [node('a', 'capped')]));
    expect(box('a').width).toBe(48);
  });
});
