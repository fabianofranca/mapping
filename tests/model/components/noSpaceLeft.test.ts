// B2 of #5491 (rule item 2, owner's decision 7, decision 29): a child that gets 0 on an axis while it asks for more
// has the warning `no space left for <child>`, in the template and in `layoutScreen`. It only informs.
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_FORMAT_VERSION_LAYOUT,
  type ComponentFile,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { type LayoutNode, layoutScreen } from '../../../src/model/components/layout';
import { loadLibrary } from '../../../src/model/components/library';
import type { FrameNode, SceneNode } from '../../../src/model/components/scene';

type Raw = Record<string, unknown>;

const frame = (over: Raw, children: Raw[] = []): Raw => ({
  type: 'frame',
  children,
  ...over,
});
const rect = (width: number | string, height: number | string, over: Raw = {}): Raw => ({
  type: 'rect',
  width,
  height,
  ...over,
});

const file = (template: Raw): ComponentFile =>
  ({
    format: 'mapping-component',
    formatVersion: COMPONENT_FORMAT_VERSION_LAYOUT,
    id: 'no-space',
    name: 'No space',
    size: { width: 328, height: 100 },
    template,
  }) as unknown as ComponentFile;

const draw = (template: Raw, width: number, height: number) =>
  instantiate(
    file(template),
    {},
    { x: 0, y: 0, width, height },
    { measure: approximateMeasurer },
  );
const kids = (root: SceneNode): SceneNode[] => [...(root as FrameNode).children];
const noSpace = (warnings: readonly string[]): string[] =>
  warnings.filter((w) => w.startsWith('no space left for'));

describe('the template: no space left for a child', () => {
  it('a sibling after a fill-max in a row is left 0 with the warning', () => {
    const { root, warnings } = draw(
      frame({ width: 328, height: 20, layout: { type: 'row' } }, [
        rect('fill-max', 10),
        rect(48, 10, { name: 'sibling' }),
      ]),
      328,
      20,
    );
    expect(kids(root).map((k) => k.width)).toEqual([328, 0]);
    expect(noSpace(warnings)).toEqual(['no space left for sibling']);
  });

  it('a px sibling after a px child that takes the whole row is left 0 with the warning', () => {
    const { warnings } = draw(
      frame({ width: 100, height: 20, layout: { type: 'row' } }, [
        rect(100, 10),
        rect(48, 10, { name: 'late' }),
      ]),
      100,
      20,
    );
    expect(noSpace(warnings)).toEqual(['no space left for late']);
  });

  it('a column: a second fill-max after a fill-max is left 0 with the warning', () => {
    const { root, warnings } = draw(
      frame({ width: 50, height: 100, layout: { type: 'column' } }, [
        rect(10, 'fill-max'),
        rect(10, 'fill-max', { name: 'below' }),
      ]),
      50,
      100,
    );
    expect(kids(root).map((k) => k.height)).toEqual([100, 0]);
    expect(noSpace(warnings)).toEqual(['no space left for below']);
  });

  it('no warning when each child gets room, even a fill-max after a fixed one', () => {
    const { warnings } = draw(
      frame({ width: 328, height: 20, layout: { type: 'row' } }, [
        rect(100, 10),
        rect('fill-max', 10),
      ]),
      328,
      20,
    );
    expect(noSpace(warnings)).toEqual([]);
  });

  it('an empty child that asks for nothing gets no warning', () => {
    const { warnings } = draw(
      frame({ width: 100, height: 20, layout: { type: 'row' } }, [
        rect(100, 10),
        rect(0, 10),
      ]),
      100,
      20,
    );
    expect(noSpace(warnings)).toEqual([]);
  });
});

describe('layoutScreen: no space left for an instance', () => {
  const comp = (id: string, sizing: Raw, template: Raw = {}): ComponentFile =>
    ({
      format: 'mapping-component',
      formatVersion: COMPONENT_FORMAT_VERSION_LAYOUT,
      id,
      name: id,
      size: { width: 10, height: 10 },
      sizing,
      template: { type: 'frame', layout: { type: 'none' }, ...template },
    }) as unknown as ComponentFile;
  const slot = (type: 'row' | 'column'): Raw => ({
    children: [
      {
        type: 'slot',
        anchors: { left: 0, right: 0, top: 0, bottom: 0 },
        layout: { type, gap: 8 },
      },
    ],
  });
  const components = [
    comp('row', { width: 'fill', height: 40 }, slot('row')),
    comp('col', { width: 40, height: 'fill' }, slot('column')),
    comp('fixed', { width: 100, height: 30 }),
    comp('max', { width: 'fill-max', height: 'fill-max' }),
  ];
  const library = loadLibrary([
    {
      path: 'spec.json',
      text: JSON.stringify({
        format: 'mapping-spec',
        formatVersion: 4,
        id: 'no-space',
        name: 'No space',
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
  ): LayoutNode => ({ id, typeId, values: {}, children });
  const run = (root: LayoutNode) =>
    layoutScreen(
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

  it('a child after a fill-max in a row is left 0 with the warning', () => {
    const { screen, warnings } = run(
      node('r', 'row', [node('m', 'max'), node('late', 'fixed')]),
    );
    expect(screen.instances.find((i) => i.id === 'late')?.box.width).toBe(0);
    expect(noSpace(warnings)).toEqual(['no space left for late']);
  });

  it('a second fill-max after a fill-max in a column is left 0 with the warning', () => {
    const { warnings } = run(node('c', 'col', [node('m', 'max'), node('late', 'max')]));
    expect(noSpace(warnings)).toEqual(['no space left for late']);
  });

  it('a fill-max after a fixed child has no warning', () => {
    const { warnings } = run(node('r', 'row', [node('a', 'fixed'), node('m', 'max')]));
    expect(noSpace(warnings)).toEqual([]);
  });

  it('the warning only informs: the layout still places every instance', () => {
    const { screen } = run(node('r', 'row', [node('m', 'max'), node('late', 'fixed')]));
    expect(screen.instances.map((i) => i.id).sort()).toEqual(['late', 'm', 'r']);
  });
});
