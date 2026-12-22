// C2 of #5491 (rule items 1 and 2, decisions 30 and 31): in a screen without geometry
// (`layoutScreen`) a `row`/`column` instance passes the space in children order on the main axis and
// the content on the cross axis, and measures each child within it, as inside a component (C1).
import { describe, expect, it } from 'vitest';
import type { ComponentFile } from '../../../src/model/components/componentFormat';
import { approximateMeasurer } from '../../../src/model/components/instantiate';
import { type LayoutNode, layoutScreen } from '../../../src/model/components/layout';
import { loadLibrary } from '../../../src/model/components/library';

type Sizing = NonNullable<ComponentFile['sizing']>;
type Raw = Record<string, unknown>;

function component(
  id: string,
  size: { width: number; height: number },
  sizing: Sizing,
  template: Raw = {},
): ComponentFile {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size,
    sizing,
    template: { type: 'frame', layout: { type: 'none' }, ...template },
  } as ComponentFile;
}

/** A container whose only slot fills it and arranges the children as `type`. */
function container(id: string, type: 'row' | 'column', sizing: Sizing, gap = 0) {
  return component(id, { width: 100, height: 40 }, sizing, {
    children: [
      {
        type: 'slot',
        anchors: { left: 0, right: 0, top: 0, bottom: 0 },
        layout: { type, gap },
      },
    ],
  });
}

/** A text of font 10 (5.5 px per character), `hug` × `hug`, or as the caller sizes it. */
const textBox = (id: string, sizing: Sizing) =>
  component(id, { width: 10, height: 12 }, sizing, {
    children: [
      {
        type: 'text',
        text: { $field: 'text', default: '' },
        font: { size: 10, lineHeight: 12 },
        anchors: { left: 0, top: 0 },
      },
    ],
  });

const COMPONENTS: ComponentFile[] = [
  component('block136', { width: 136, height: 40 }, { width: 136, height: 40 }),
  container('row', 'row', { width: 'fill', height: 60 }, 8),
  container('col100', 'column', { width: 100, height: 'hug' }),
  container('row-hug', 'row', { width: 'hug', height: 'hug' }),
  textBox('label', { width: 'hug', height: 'hug' }),
  textBox('label-fill', { width: 'fill', height: 'hug' }),
];

const spec = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: 'space-in-order',
  name: 'Space in order',
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#1E88E5',
      annotationTypes: COMPONENTS.map((c) => ({
        id: c.id,
        name: c.id,
        component: `components/${c.id}.json`,
        fields: c.id.startsWith('label')
          ? [{ key: 'text', label: 'Text', type: 'string', default: '' }]
          : [],
      })),
    },
  ],
};

const library = loadLibrary([
  { path: 'spec.json', text: JSON.stringify(spec) },
  ...COMPONENTS.map((c) => ({
    path: `components/${c.id}.json`,
    text: JSON.stringify(c),
  })),
]);

const node = (
  id: string,
  typeId: string,
  values: LayoutNode['values'] = {},
  children: readonly LayoutNode[] = [],
): LayoutNode => ({ id, typeId, values, children });

function run(root: LayoutNode, width = 200, height = 400) {
  const result = layoutScreen(
    {
      id: 's',
      name: 'Screen',
      width,
      height,
      background: '#FFF',
      roots: [{ node: root }],
    },
    library,
    approximateMeasurer,
  );
  const box = (id: string) => {
    const found = result.screen.instances.find((i) => i.id === id);
    if (!found) throw new Error(`no instance ${id}`);
    return found.box;
  };
  return { result, box };
}

describe('C2: the screen passes the space in children order', () => {
  it('the problem-free library loads', () => {
    expect(library.problems).toEqual([]);
  });

  it('a row of two fixed 136 children in 200 (gap 8) gives 136 and 56', () => {
    const { box } = run(
      node('r', 'row', {}, [node('a', 'block136'), node('b', 'block136')]),
    );
    expect(box('a').width).toBe(136);
    expect(box('b').width).toBe(56);
    expect(box('b').x).toBe(144);
  });

  it('a long text in a fixed 100 column wraps', () => {
    const { box } = run(
      node('c', 'col100', {}, [
        node('t', 'label', { text: 'aaaa bbbb cccc dddd eeee ffff' }),
      ]),
    );
    expect(box('c').width).toBe(100);
    expect(box('t').width).toBeLessThanOrEqual(100);
    expect(box('t').height).toBeGreaterThan(12);
  });

  it('a `fill` child in a `hug` parent counts by its content', () => {
    const { box } = run(
      node('r', 'row-hug', {}, [node('t', 'label-fill', { text: 'abcd' })]),
    );
    expect(box('t').width).toBe(22);
    expect(box('r').width).toBe(22);
  });

  it('a hugging row gives its `fill` children equal tracks of the widest one, as a frame does', () => {
    const { box } = run(
      node('r', 'row-hug', {}, [
        node('a', 'label-fill', { text: 'ab' }),
        node('b', 'label-fill', { text: 'abcdefgh' }),
      ]),
    );
    expect(box('r').width).toBe(88);
    expect(box('a').width).toBe(44);
    expect(box('b').width).toBe(44);
  });
});
