// HC2 of #5611 (decisions 5 and 6): `layoutScreen` and Arrange cut the height as they cut the width.
import { describe, expect, it } from 'vitest';
import type { ComponentFile } from '../../src/model/components/componentFormat';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import { type LayoutNode, layoutScreen } from '../../src/model/components/layout';
import { loadLibrary } from '../../src/model/components/library';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  arrangeMarking,
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type Project,
  type Rect,
} from '../../src/model';
import { emptyProject, marking } from './fixtures';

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
const container = (id: string, type: 'row' | 'column', sizing: Sizing, gap = 0) =>
  component(id, { width: 100, height: 200 }, sizing, {
    children: [
      {
        type: 'slot',
        anchors: { left: 0, right: 0, top: 0, bottom: 0 },
        layout: { type, gap },
      },
    ],
  });

/** A text of font 10 (line height 12), `hug` × `hug`. */
const textBox = (id: string) =>
  component(
    id,
    { width: 10, height: 12 },
    { width: 'hug', height: 'hug' },
    {
      children: [
        {
          type: 'text',
          text: { $field: 'text', default: '' },
          font: { size: 10, lineHeight: 12 },
          anchors: { left: 0, top: 0 },
        },
      ],
    },
  );

const COMPONENTS: ComponentFile[] = [
  component('tall136', { width: 40, height: 136 }, { width: 40, height: 136 }),
  component('tall100', { width: 40, height: 100 }, { width: 40, height: 100 }),
  container('col200', 'column', { width: 100, height: 200 }, 8),
  container('row60', 'row', { width: 200, height: 60 }),
  textBox('label'),
];

const spec = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: 'height-cut',
  name: 'Height cut',
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#1E88E5',
      annotationTypes: COMPONENTS.map((c) => ({
        id: c.id,
        name: c.id,
        component: `components/${c.id}.json`,
        fields:
          c.id === 'label'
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

function run(root: LayoutNode) {
  const result = layoutScreen(
    {
      id: 's',
      name: 'Screen',
      width: 300,
      height: 400,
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

describe('HC2: layoutScreen cuts the height', () => {
  it('the library loads without problems', () => {
    expect(library.problems).toEqual([]);
  });

  it('a column fixed at 200 high (gap 8) with two 136-high children gives 136 and 56', () => {
    const { box } = run(
      node('c', 'col200', {}, [node('a', 'tall136'), node('b', 'tall136')]),
    );
    expect(box('a').height).toBe(136);
    expect(box('b').height).toBe(56);
    expect(box('b').y - box('c').y).toBe(144);
  });

  it('a child taller than a row’s content is cut to it', () => {
    const { box } = run(node('r', 'row60', {}, [node('a', 'tall100')]));
    expect(box('a').height).toBe(60);
  });

  it('a text cut on the height gives no `text larger than the box`', () => {
    const { result } = run(
      node('c', 'col200', {}, [
        node('a', 'tall136'),
        node('b', 'tall136'),
        node('t', 'label', { text: 'hello' }),
      ]),
    );
    const warnings = JSON.stringify(result.warnings ?? result);
    expect(warnings).not.toContain('text larger than the box');
  });
});

// Arrange (`componentArrange.ts`): the same cut on the height of a materialized column.
type Json = Record<string, unknown>;
const ASPEC = 'hcut';
const frame = (children: Json[], extra: Json = {}): Json => ({
  type: 'frame',
  layout: { type: 'none' },
  fill: '#EEEEEE',
  children,
  ...extra,
});
const aComponent = (
  id: string,
  extra: Json,
  children: Json[],
  root: Json = {},
): Json => ({
  format: 'mapping-component',
  formatVersion: 4,
  id,
  name: id,
  ...extra,
  template: frame(children, root),
});
const slot = (layout: Json): Json => ({
  type: 'slot',
  anchors: { left: 0, right: 0, top: 0, bottom: 0 },
  layout: { gap: 8, padding: 0, align: 'start', ...layout },
});
const ACOMPONENTS: Record<string, Json> = {
  'col-200': aComponent('col-200', { size: { width: 100, height: 200 } }, [
    slot({ type: 'column' }),
  ]),
  'row-60': aComponent('row-60', { size: { width: 200, height: 60 } }, [
    slot({ type: 'row' }),
  ]),
  'tall-136': aComponent(
    'tall-136',
    {
      size: { width: 40, height: 136 },
      minSize: { width: 24, height: 24 },
    },
    [],
  ),
  'text-hug': aComponent(
    'text-hug',
    { size: { width: 10, height: 12 }, sizing: { width: 'hug', height: 'hug' } },
    [
      {
        type: 'text',
        text: 'The quick brown fox jumps over the lazy dog',
        font: { size: 14, lineHeight: 20 },
        anchors: { left: 0, top: 0 },
      },
    ],
  ),
};
const ASPEC_JSON = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: ASPEC,
  name: 'Height cut',
  version: 1,
  layers: [
    {
      id: 'components',
      name: 'Components',
      color: '#6750A4',
      annotationTypes: Object.keys(ACOMPONENTS).map((id) => ({
        id,
        name: id,
        component: `components/${id}.json`,
        fields: [],
      })),
    },
  ],
};
const catalog: ComponentCatalog = (() => {
  const parsed = parseSpec(ASPEC_JSON);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const texts = new Map(
    Object.entries(ACOMPONENTS).map(([id, c]) => [
      `specs/hcut/components/${id}.json`,
      JSON.stringify(c),
    ]),
  );
  const loaded = loadSpecComponents(parsed.spec, 'specs/hcut/hcut.spec.json', 1, (path) =>
    texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[ASPEC, loaded]]);
})();

function baseProject(): Project {
  const parsed = parseSpec(ASPEC_JSON);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let n = 0;
  const p = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `HC${++n}`,
    packageSpecName: 'hcut.spec.json',
  });
  return addContainer(p, {
    id: 'I1',
    file: 'images/screen.png',
    width: 1000,
    height: 800,
  });
}
const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});
const put = (
  p: Project,
  id: string,
  typeId: string,
  at: Rect,
  parentId: string | null = null,
) =>
  addComponentMarking(
    p,
    catalog,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId,
      specId: ASPEC,
      typeId,
      rect: at,
    },
    approximateMeasurer,
  );
const arrange = (p: Project) => arrangeMarking(p, catalog, 'C', approximateMeasurer);
const rectOf = (p: Project, id: string): Rect => marking(p, id).rect;

describe('HC2: Arrange cuts the height', () => {
  const column = (kids: readonly string[]): Project => {
    let p = put(baseProject(), 'C', 'col-200', rect(100, 100, 100, 200));
    kids.forEach((typeId, i) => {
      p = put(p, `T${i + 1}`, typeId, rect(100, 100 + i * 140, 40, 136), 'C');
    });
    return p;
  };

  it('a column slot 200 high (gap 8) with two 136-high children gives 136 and 56', () => {
    const { project } = arrange(column(['tall-136', 'tall-136']));
    expect(rectOf(project, 'T1').height).toBe(136);
    expect(rectOf(project, 'T2').height).toBe(56);
    expect(rectOf(project, 'T2').y).toBe(244);
  });

  it('a child taller than a row’s content is cut to it', () => {
    let p = put(baseProject(), 'C', 'row-60', rect(100, 100, 200, 60));
    p = put(p, 'T1', 'tall-136', rect(100, 100, 40, 136), 'C');
    expect(rectOf(arrange(p).project, 'T1').height).toBe(60);
  });

  it('a child the space ran out before keeps at least one pixel', () => {
    const { project } = arrange(column(['tall-136', 'tall-136', 'tall-136']));
    expect(rectOf(project, 'T3').height).toBeGreaterThanOrEqual(1);
  });

  it('a text cut on the height gives no `text larger than the box`', () => {
    let p = column(['tall-136']);
    p = put(p, 'T2', 'text-hug', rect(100, 244, 100, 40), 'C');
    const { warnings } = arrange(p);
    expect(warnings.map((w) => w.text).join('\n')).not.toContain(
      'text larger than the box',
    );
  });

  it('a second run of the layout on its own output changes nothing', () => {
    const once = arrange(column(['tall-136', 'tall-136']));
    const twice = arrange(once.project);
    expect(twice.project.markings.map((m) => m.rect)).toEqual(
      once.project.markings.map((m) => m.rect),
    );
  });
});
