// B1 of #5491 (rule "fill-max" line, decisions 6, 12 and 27): the sizing value `"fill-max"` takes the whole
// space the parent passes, in children order and never as a weight; off the main axis of a flow it equals `fill`.
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_FORMAT_VERSIONS,
  COMPONENT_FORMAT_VERSION_LAYOUT,
  type ComponentFile,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../../src/model/components/instantiate';
import { validateComponent } from '../../../src/model/components/parseComponent';
import { type LayoutNode, layoutScreen } from '../../../src/model/components/layout';
import { loadLibrary } from '../../../src/model/components/library';
import type { FrameNode, SceneNode } from '../../../src/model/components/scene';

type Raw = Record<string, unknown>;

const FONT = { size: 10, weight: 600, lineHeight: 12 };
const text = (value: string, over: Raw = {}): Raw => ({
  type: 'text',
  text: value,
  font: FONT,
  ...over,
});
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

function file(
  template: Raw,
  formatVersion = COMPONENT_FORMAT_VERSION_LAYOUT,
): ComponentFile {
  return {
    format: 'mapping-component',
    formatVersion,
    id: 'fill-max',
    name: 'Fill max',
    size: { width: 328, height: 100 },
    template,
  } as unknown as ComponentFile;
}

const options = { measure: approximateMeasurer };
const draw = (template: Raw, width: number, height: number, version?: number) =>
  instantiate(file(template, version), {}, { x: 0, y: 0, width, height }, options);
const kids = (root: SceneNode): SceneNode[] => [...(root as FrameNode).children];

describe('fill-max on the main axis of a row or column, in children order', () => {
  it('[fill-max hug-content 40, fixed 48] in 328 gives 328 and 0', () => {
    const { root } = draw(
      frame({ width: 328, height: 20, layout: { type: 'row' } }, [
        rect('fill-max', 10),
        rect(48, 10),
      ]),
      328,
      20,
    );
    expect(kids(root).map((k) => k.width)).toEqual([328, 0]);
  });

  it('fill-max after a fixed 100 takes 228', () => {
    const { root } = draw(
      frame({ width: 328, height: 20, layout: { type: 'row' } }, [
        rect(100, 10),
        rect('fill-max', 10),
      ]),
      328,
      20,
    );
    expect(kids(root).map((k) => k.width)).toEqual([100, 228]);
  });

  it('in a column it takes the height left after the earlier child and the gap', () => {
    const { root } = draw(
      frame({ width: 50, height: 100, layout: { type: 'column', gap: 8 } }, [
        rect(10, 30),
        rect(10, 'fill-max'),
      ]),
      50,
      100,
    );
    expect(kids(root).map((k) => k.height)).toEqual([30, 62]);
  });

  it('is never a weight: a `fill` after it gets nothing', () => {
    const { root } = draw(
      frame({ width: 200, height: 20, layout: { type: 'row' } }, [
        rect('fill-max', 10),
        rect('fill', 10),
      ]),
      200,
      20,
    );
    expect(kids(root).map((k) => k.width)).toEqual([200, 0]);
  });
});

describe('fill-max elsewhere equals fill', () => {
  it('on the cross axis', () => {
    const { root } = draw(
      frame({ width: 200, height: 60, layout: { type: 'row' } }, [rect(40, 'fill-max')]),
      200,
      60,
    );
    expect(kids(root)[0]?.height).toBe(60);
  });

  it('in a none box', () => {
    const { root } = draw(
      frame({ width: 200, height: 60, layout: { type: 'none' } }, [
        rect('fill-max', 'fill-max'),
      ]),
      200,
      60,
    );
    expect([kids(root)[0]?.width, kids(root)[0]?.height]).toEqual([200, 60]);
  });

  it('in a grid cell', () => {
    const grid = (size: number | string) =>
      draw(
        frame(
          {
            width: 200,
            height: 60,
            layout: { type: 'grid', columns: 2, gap: 0 },
          },
          [rect(size, 10)],
        ),
        200,
        60,
      );
    expect(kids(grid('fill-max').root)[0]?.width).toBe(kids(grid('fill').root)[0]?.width);
  });

  it('in a hug parent it counts by its content', () => {
    const measure = (width: string) =>
      measureComponent(
        file(frame({ layout: { type: 'row' } }, [text('abcd', { width }), rect(30, 10)])),
        {},
        { width: null, height: null },
        options,
      ).width;
    expect(measure('fill-max')).toBe(measure('fill'));
    expect(measure('fill-max')).toBeCloseTo(24 + 30, 6);
  });
});

describe('versions', () => {
  const template = frame({ layout: { type: 'row' } }, [rect('fill-max', 10)]);

  it('the version constant is accepted and 5 is the provisional one', () => {
    expect(COMPONENT_FORMAT_VERSION_LAYOUT).toBe(5);
    expect(COMPONENT_FORMAT_VERSIONS).toContain(COMPONENT_FORMAT_VERSION_LAYOUT);
  });

  it('the literal in formatVersion 5 is valid', () => {
    expect(validateComponent(file(template))).toEqual([]);
  });

  it('the literal in formatVersion 4 is `only allowed with formatVersion 5`', () => {
    const found = validateComponent(file(template, 4));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('template.children[0].width');
    expect(found[0]).toContain('only allowed with formatVersion 5');
  });

  it('by expression in formatVersion 4 it falls back with `invalid value in width: fill-max`', () => {
    const result = instantiate(
      file(
        frame({ layout: { type: 'row' } }, [
          rect({ $field: 'w' } as unknown as string, 10),
        ]),
        4,
      ),
      { w: 'fill-max' },
      { x: 0, y: 0, width: 200, height: 20 },
      options,
    );
    expect(result.warnings).toContain('invalid value in width: fill-max');
  });

  it('a weight on a fill-max child is the existing error', () => {
    const found = validateComponent(
      file(frame({ layout: { type: 'row' } }, [rect('fill-max', 10, { weight: 2 })])),
    );
    expect(found.join('\n')).toContain('weight: only valid on a fill child');
  });

  it('the root `sizing` accepts it from 5 and refuses the literal in 4', () => {
    const withSizing = (v: number) =>
      ({ ...file(template, v), sizing: { width: 'fill-max' } }) as ComponentFile;
    expect(validateComponent(withSizing(5))).toEqual([]);
    expect(validateComponent(withSizing(4)).join('\n')).toContain(
      'only allowed with formatVersion 5',
    );
  });
});

describe('fill-max in the screen without geometry (`layoutScreen`)', () => {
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
  const slot = (type: 'row' | 'column', gap: number): Raw => ({
    children: [
      {
        type: 'slot',
        anchors: { left: 0, right: 0, top: 0, bottom: 0 },
        layout: { type, gap },
      },
    ],
  });
  const components = [
    comp('row', { width: 'fill', height: 40 }, slot('row', 8)),
    comp('col', { width: 40, height: 'fill' }, slot('column', 8)),
    comp('fixed', { width: 100, height: 30 }),
    comp('max', { width: 'fill-max', height: 'fill-max' }),
  ];
  const library = loadLibrary([
    {
      path: 'spec.json',
      text: JSON.stringify({
        format: 'mapping-spec',
        formatVersion: 4,
        id: 'fill-max',
        name: 'Fill max',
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

  it('the library loads', () => {
    expect(library.problems).toEqual([]);
  });

  it('in a row, after a fixed 100 and a gap of 8, it takes 92', () => {
    const box = run(node('r', 'row', [node('a', 'fixed'), node('m', 'max')]));
    expect(box('a').width).toBe(100);
    expect(box('m').width).toBe(92);
    expect(box('m').x).toBe(108);
  });

  it('in a row, a child after it gets 0', () => {
    const box = run(node('r', 'row', [node('m', 'max'), node('a', 'fixed')]));
    expect(box('m').width).toBe(200);
    expect(box('a').width).toBe(0);
  });

  it('in a column it takes the height left; on the cross axis it equals fill', () => {
    const box = run(node('c', 'col', [node('a', 'fixed'), node('m', 'max')]));
    expect(box('m').height).toBe(300 - 30 - 8);
    expect(box('m').width).toBe(40);
  });
});
