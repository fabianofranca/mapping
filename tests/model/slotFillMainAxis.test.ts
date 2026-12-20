// Decisions 18 and 19 of #5441: a `fill` main axis without a root `weight` counts as weight 1 in a `row`/`column` slot.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  arrangeMarking,
  fitMarking,
  sizeDifferences,
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
  type Rect,
} from '../../src/model';
import { emptyProject, marking } from './fixtures';

type Json = Record<string, unknown>;

const SPEC_ID = 'fillmain';
const SPEC_FILE = 'specs/fillmain/fillmain.spec.json';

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

const COMPONENTS: Record<string, Json> = {
  'row-300': rowComponent('row-300', { width: 300, height: 56 }),
  'wrap-row': rowComponent('wrap-row', { width: 100, height: 120 }, {}, { wrap: 'wrap' }),
  'col-300': rowComponent(
    'col-300',
    { width: 56, height: 300 },
    {},
    { type: 'column', align: 'start' },
  ),
  'hug-row': rowComponent(
    'hug-row',
    { width: 300, height: 56 },
    { sizing: { width: 'hug', height: 'hug' }, minSize: { width: 20, height: 20 } },
  ),
  'grid-box': rowComponent(
    'grid-box',
    { width: 300, height: 56 },
    {},
    { type: 'grid', columns: 1 },
  ),
  'fill-item': item('fill-item', { sizing: { width: 'fill', height: 'fill' } }),
  'weight-2': item('weight-2', { weight: 2, sizing: { width: 'fill', height: 'fill' } }),
  'capped-fill': item(
    'capped-fill',
    { sizing: { width: 'fill', height: 'fill' } },
    { maxWidth: 60 },
  ),
  // Its floor is what a `wrap` line breaks by.
  'floor-fill': item(
    'floor-fill',
    { sizing: { width: 'fill', height: 'fill' } },
    { minWidth: 60 },
  ),
  // `fill` wide, `hug` tall: Fit may only touch the height.
  'fill-hug': item('fill-hug', { sizing: { width: 'fill', height: 'hug' } }, {}, [
    {
      type: 'text',
      text: 'Hello',
      font: { size: 14, lineHeight: 20 },
      anchors: { left: 0, top: 10 },
    },
  ]),
  'fixed-item': item('fixed-item'),
};

const SPEC_JSON = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: SPEC_ID,
  name: 'Fill main',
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
      `specs/fillmain/components/${id}.json`,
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
    packageSpecName: 'fillmain.spec.json',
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
  const size = column ? box(100, 100, 56, 300) : box(100, 100, 300, 56);
  let p = add(baseProject(), 'C', parent, size);
  kids.forEach((typeId, i) => {
    const at = column ? box(108, 108 + i * 44, 40, 40) : box(108 + i * 44, 108, 40, 40);
    p = add(p, `T${i + 1}`, typeId, at, 'C');
  });
  return p;
}

const arrange = (p: Project) => arrangeMarking(p, catalog, 'C', approximateMeasurer);
const rectOf = (p: Project, id: string): Rect => marking(p, id).rect;

describe('arrangeMarking: a fill main axis takes the remaining space (decision 18)', () => {
  it('one fill child in a row takes the width left by the padding', () => {
    const { project } = arrange(withKids('row-300', ['fill-item']));
    expect(rectOf(project, 'T1').width).toBe(284);
  });

  it('one fill child in a column takes the height left by the padding', () => {
    const { project } = arrange(withKids('col-300', ['fill-item'], true));
    expect(rectOf(project, 'T1').height).toBe(284);
  });

  it('two fill children split the space', () => {
    const { project } = arrange(withKids('row-300', ['fill-item', 'fill-item']));
    expect(rectOf(project, 'T1').width).toBe(138);
    expect(rectOf(project, 'T2').width).toBe(138);
  });

  it('a fill child and a weight 2 sibling split it 1:2', () => {
    const { project } = arrange(withKids('row-300', ['fill-item', 'weight-2']));
    expect(rectOf(project, 'T1').width).toBeCloseTo(92, 5);
    expect(rectOf(project, 'T2').width).toBeCloseTo(184, 5);
  });

  it('a fixed sibling keeps its size and the fill child takes the rest', () => {
    const { project } = arrange(withKids('row-300', ['fixed-item', 'fill-item']));
    expect(rectOf(project, 'T1').width).toBe(40);
    expect(rectOf(project, 'T2').width).toBe(236);
  });

  it('the ceiling freezes a fill child and the other takes the rest', () => {
    const { project } = arrange(withKids('row-300', ['capped-fill', 'fill-item']));
    expect(rectOf(project, 'T1').width).toBe(60);
    expect(rectOf(project, 'T2').width).toBe(216);
  });

  it('a wrap slot shares each line on its own', () => {
    const { project } = arrange(withKids('wrap-row', ['floor-fill', 'floor-fill']));
    const [a, b] = [rectOf(project, 'T1'), rectOf(project, 'T2')];
    // Each fill child fills a line of its own: the width of the slot minus its padding.
    expect(a.width).toBe(84);
    expect(b.width).toBe(84);
    expect(b.y).toBeGreaterThan(a.y);
  });

  it('arranging again changes nothing', () => {
    const first = arrange(withKids('row-300', ['fill-item', 'weight-2'])).project;
    expect(arrange(first).project).toBe(first);
  });
});

describe('arrangeMarking: what decision 18 leaves alone (decision 19)', () => {
  it('the cross axis is not shared: a fill height stays the slot cross rule', () => {
    const { project } = arrange(withKids('row-300', ['fill-item']));
    expect(rectOf(project, 'T1').height).toBe(40);
  });

  it('a grid slot keeps its own rule', () => {
    const { project } = arrange(withKids('grid-box', ['fill-item']));
    expect(rectOf(project, 'T1').width).toBe(284);
  });

  it('in a hug parent a fill child counts by its content measure', () => {
    const { project } = arrange(withKids('hug-row', ['fill-hug', 'fixed-item']));
    // Decision 12 of #5511: the `hug` slot counts `fill-hug` by its content measure (39), then gives it the share:
    // padding 8 + 39 + gap 8 + 40 (fixed) + padding 8.
    expect(rectOf(project, 'T1').width).toBe(39);
    expect(rectOf(project, 'T2').width).toBe(40);
    expect(rectOf(project, 'C').width).toBe(103);
  });

  it('fitMarking leaves the shared main axis alone', () => {
    const p = arrange(withKids('row-300', ['fill-hug'])).project;
    const fitted = fitMarking(p, catalog, 'T1', approximateMeasurer);
    expect(rectOf(p, 'T1').width).toBe(284);
    expect(rectOf(fitted, 'T1').width).toBe(284);
  });
});

describe('old projects: a fill child stored at its old size is listed (decision 20)', () => {
  it('sizeDifferences lists the fill child that still has the type size', () => {
    const differing = sizeDifferences(
      withKids('row-300', ['fill-item']),
      catalog,
      approximateMeasurer,
    );
    expect([...differing.keys()]).toContain('T1');
    const fitted = arrange(withKids('row-300', ['fill-item'])).project;
    expect([
      ...sizeDifferences(fitted, catalog, approximateMeasurer).keys(),
    ]).not.toContain('T1');
  });
});
