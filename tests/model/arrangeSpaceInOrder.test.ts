// Decision 21 of #5491 (A3, the rule, items 1 to 3): Arrange passes each child the space in children order.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  arrangeMarking,
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
  type Rect,
} from '../../src/model';
import { emptyProject, marking } from './fixtures';

type Json = Record<string, unknown>;

const SPEC_ID = 'inorder';
const SPEC_FILE = 'specs/inorder/inorder.spec.json';

const frame = (children: Json[], extra: Json = {}): Json => ({
  type: 'frame',
  layout: { type: 'none' },
  fill: '#EEEEEE',
  children,
  ...extra,
});

/** A container whose slot is a `row` (gap 8, padding 8, `align: center`), as `expand-row` of `library-gaps`. */
function rowComponent(
  id: string,
  size: Json,
  extra: Json = {},
  slotLayout: Json = {},
): Json {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size,
    ...extra,
    template: frame([
      {
        type: 'slot',
        anchors: { left: 0, right: 0, top: 0, bottom: 0 },
        layout: { type: 'row', gap: 8, padding: 8, align: 'center', ...slotLayout },
      },
    ]),
  };
}

function item(
  id: string,
  extra: Json = {},
  root: Json = {},
  children: Json[] = [],
): Json {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size: { width: 40, height: 40 },
    minSize: { width: 24, height: 24 },
    ...extra,
    template: frame(children, { fill: '#7C3AED', ...root }),
  };
}

const text = (value: string, extra: Json = {}): Json => ({
  type: 'text',
  text: value,
  font: { size: 14, lineHeight: 20 },
  anchors: { left: 0, top: 0 },
  ...extra,
});

const COMPONENTS: Record<string, Json> = {
  'row-200': rowComponent('row-200', { width: 200, height: 56 }, {}, { padding: 0 }),
  'row-150': rowComponent('row-150', { width: 150, height: 56 }, {}, { padding: 0 }),
  'row-100': rowComponent('row-100', { width: 100, height: 56 }, {}, { padding: 0 }),
  'row-scroll': rowComponent(
    'row-scroll',
    { width: 200, height: 56 },
    {},
    { padding: 0, scroll: true },
  ),
  'col-100': rowComponent(
    'col-100',
    { width: 100, height: 300 },
    {},
    { type: 'column', align: 'start', padding: 0 },
  ),
  'hug-col': rowComponent(
    'hug-col',
    { width: 60, height: 60 },
    { sizing: { width: 'hug', height: 'hug' } },
    { type: 'column', align: 'start', padding: 0 },
  ),
  'hug-row': rowComponent(
    'hug-row',
    { width: 300, height: 56 },
    { sizing: { width: 'hug', height: 'hug' } },
    { padding: 0 },
  ),
  'fixed-136': item('fixed-136', { size: { width: 136, height: 40 } }),
  'fixed-item': item('fixed-item'),
  'tall-item': item('tall-item', { size: { width: 40, height: 400 } }),
  'fill-item': item('fill-item', { sizing: { width: 'fill', height: 'fill' } }),
  'weight-1': item('weight-1', { weight: 1, sizing: { width: 'fill', height: 'fill' } }),
  'text-hug': item(
    'text-hug',
    { sizing: { width: 'hug', height: 'hug' } },
    { fill: '#FFFFFF' },
    [text('The quick brown fox jumps over the lazy dog')],
  ),
  'empty-box': item('empty-box', {
    size: { width: 40, height: 40 },
    minSize: { width: 8, height: 8 },
    sizing: { width: 'hug', height: 'hug' },
  }),
};

const SPEC_JSON = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: SPEC_ID,
  name: 'In order',
  version: 1,
  layers: [
    {
      id: 'components',
      name: 'Components',
      color: '#6750A4',
      annotationTypes: Object.keys(COMPONENTS).map((id) => ({
        id,
        name: id,
        component: `components/${id}.json`,
        fields: [],
      })),
    },
  ],
};

function catalogOf(): ComponentCatalog {
  const parsed = parseSpec(SPEC_JSON);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const texts = new Map(
    Object.entries(COMPONENTS).map(([id, c]) => [
      `specs/inorder/components/${id}.json`,
      JSON.stringify(c),
    ]),
  );
  const loaded = loadSpecComponents(parsed.spec, SPEC_FILE, 1, (path) => texts.get(path));
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SPEC_ID, loaded]]);
}

const catalog = catalogOf();

function baseProject(): Project {
  const parsed = parseSpec(SPEC_JSON);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let n = 0;
  const p = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'inorder.spec.json',
  });
  return addContainer(p, {
    id: 'I1',
    file: 'images/screen.png',
    width: 1000,
    height: 800,
  });
}

const box = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

function add(
  p: Project,
  id: string,
  typeId: string,
  rect: Rect,
  parentId: string | null = null,
  extra: Partial<NewComponentArgs> = {},
): Project {
  return addComponentMarking(
    p,
    catalog,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId,
      specId: SPEC_ID,
      typeId,
      rect,
      ...extra,
    },
    approximateMeasurer,
  );
}

/** A `parent` at (100, 100) with kids laid side by side (row) or stacked (column), each 40x40 to start. */
function withKids(parent: string, kids: readonly string[], column = false): Project {
  const size = column ? box(100, 100, 100, 300) : box(100, 100, 200, 56);
  let p = add(baseProject(), 'C', parent, size);
  kids.forEach((typeId, i) => {
    const at = column ? box(100, 100 + i * 44, 40, 40) : box(100 + i * 44, 100, 40, 40);
    p = add(p, `T${i + 1}`, typeId, at, 'C');
  });
  return p;
}

const arrange = (p: Project) => arrangeMarking(p, catalog, 'C', approximateMeasurer);
const rectOf = (p: Project, id: string): Rect => marking(p, id).rect;

describe('arrangeMarking: the space is passed in children order (decision 21 of #5491)', () => {
  it('two fixed 136 children in a row 200 wide with gap 8 are 136 and 56', () => {
    const { project } = arrange(withKids('row-200', ['fixed-136', 'fixed-136']));
    expect(rectOf(project, 'T1').width).toBe(136);
    expect(rectOf(project, 'T2').width).toBe(56);
  });

  it('a fixed child wider than the content is cut to it', () => {
    const { project } = arrange(withKids('row-100', ['fixed-136']));
    expect(rectOf(project, 'T1').width).toBe(100);
  });

  it('a floor yields to the space (owner decision 8)', () => {
    // 150 - 136 - 8 = 6 is left for the second child, whose `minSize` is 24.
    const { project } = arrange(withKids('row-150', ['fixed-136', 'fixed-item']));
    expect(rectOf(project, 'T2').width).toBe(6);
  });

  it('a weighted child after a fixed one takes what is left after it', () => {
    const { project } = arrange(withKids('row-200', ['fixed-136', 'weight-1']));
    expect(rectOf(project, 'T1').width).toBe(136);
    expect(rectOf(project, 'T2').width).toBe(56);
  });

  it('a hug text 104.5 wide on one line in a column fixed at 100 wraps within it', () => {
    const { project } = arrange(withKids('col-100', ['text-hug'], true));
    const t = rectOf(project, 'T1');
    expect(t.width).toBeLessThanOrEqual(100);
    expect(t.height).toBeGreaterThan(20);
  });

  it('a hug root taller than the container stops at the container edge', () => {
    let p = add(baseProject(), 'C', 'hug-col', box(100, 100, 60, 60));
    p = add(p, 'T1', 'tall-item', box(100, 100, 40, 400), 'C');
    p = add(p, 'T2', 'tall-item', box(150, 100, 40, 400), 'C');
    const { project } = arrange(p);
    const root = rectOf(project, 'C');
    expect(root.y + root.height).toBeLessThanOrEqual(800);
  });

  it('a scrolling slot passes no limit on its axis', () => {
    const { project } = arrange(withKids('row-scroll', ['fixed-136', 'fixed-136']));
    expect(rectOf(project, 'T1').width).toBe(136);
    expect(rectOf(project, 'T2').width).toBe(136);
  });

  it('an empty box in a hug slot counts by its floor, 8', () => {
    const { project } = arrange(withKids('hug-row', ['empty-box']));
    expect(rectOf(project, 'C').width).toBe(8);
  });

  it('a child the space ran out before is left one pixel, with a warning that blocks nothing', () => {
    const { project, warnings } = arrange(
      withKids('row-100', ['fixed-136', 'fixed-item']),
    );
    expect(rectOf(project, 'T1').width).toBe(100);
    expect(rectOf(project, 'T2').width).toBe(1);
    expect(warnings.map((w) => w.text)).toContain('no space left for fixed-item');
  });

  it('a second run of the layout on its own output changes nothing', () => {
    const once = arrange(withKids('row-200', ['fixed-136', 'fixed-136', 'weight-1']));
    const twice = arrange(once.project);
    expect(twice.project.markings.map((m) => m.rect)).toEqual(
      once.project.markings.map((m) => m.rect),
    );
  });
});
