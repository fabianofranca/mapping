// Arrange reads `weightFill` (stage #5622, phase WF3, decisions 6 to 13): the marking's and the root's, in a bounded
// and a `hug` parent. A `weightFill: false` child takes only what it needs within its share; the leftover stays in the
// slot (the slot's `justify` places it), it is never given to a sibling.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  arrangeMarking,
  fitMarking,
  loadSpecComponents,
  parseSpec,
  setChildLayout,
  type ChildLayoutPatch,
  type ComponentCatalog,
  type Project,
  type Rect,
} from '../../src/model';
import { emptyProject, marking } from './fixtures';
import { createProjectStore } from '../../src/store/history';
import { createLayoutHook } from '../../src/store/layoutHook';
import { createProjectActions } from '../../src/store/project';

type Json = Record<string, unknown>;

const SPEC_ID = 'wfill';
const SPEC_FILE = 'specs/wfill/wfill.spec.json';
const FORMAT_VERSION = 6;

const frame = (children: Json[], extra: Json = {}): Json => ({
  type: 'frame',
  layout: { type: 'none' },
  fill: '#EEEEEE',
  children,
  ...extra,
});

/** A container whose slot is a row (gap 8, no padding) unless `slotLayout` says otherwise. */
function holder(id: string, size: Json, extra: Json = {}, slotLayout: Json = {}): Json {
  return {
    format: 'mapping-component',
    formatVersion: FORMAT_VERSION,
    id,
    name: id,
    size,
    ...extra,
    template: frame([
      {
        type: 'slot',
        anchors: { left: 0, right: 0, top: 0, bottom: 0 },
        layout:
          slotLayout.type === 'none'
            ? { type: 'none' }
            : { type: 'row', gap: 8, padding: 0, align: 'start', ...slotLayout },
      },
    ]),
  };
}

/** A px item of `width` x 40 (floor 8), with an optional root and a text child to measure. */
function item(id: string, width: number, extra: Json = {}, root: Json = {}): Json {
  return {
    format: 'mapping-component',
    formatVersion: FORMAT_VERSION,
    id,
    name: id,
    size: { width, height: 40 },
    minSize: { width: 8, height: 8 },
    ...extra,
    template: frame([], { fill: '#7C3AED', ...root }),
  };
}

/** A `hug` item around a rect of `width` (its content). */
const hugItem = (id: string, width: number, extra: Json = {}): Json => ({
  ...item(id, width, { sizing: { width: 'hug', height: 'hug' }, ...extra }),
  template: frame([{ type: 'rect', width, height: 40, fill: '#7C3AED' }]),
});

/** A one-line text, 50 characters (wider than 300 px at the approximate measurer), `hug`, with a given text node. */
const LONG = 'The quick brown fox jumps over the lazy dog again.';
const textItem = (id: string, font: Json, extra: Json = {}): Json => ({
  ...item(id, 100, { sizing: { width: 'hug', height: 'hug' }, ...extra }),
  template: frame([
    { type: 'text', text: LONG, font: { size: 14, lineHeight: 20, ...font } },
  ]),
});

const COMPONENTS: Record<string, Json> = {
  'row-300': holder('row-300', { width: 300, height: 56 }, {}, { gap: 8 }),
  'row-300-g0': holder('row-300-g0', { width: 300, height: 56 }, {}, { gap: 0 }),
  'row-300-between': holder(
    'row-300-between',
    { width: 300, height: 56 },
    {},
    { gap: 0, justify: 'space-between' },
  ),
  'col-300': holder('col-300', { width: 56, height: 300 }, {}, { type: 'column' }),
  'scroll-row': holder('scroll-row', { width: 300, height: 56 }, {}, { scroll: true }),
  'grid-box': holder(
    'grid-box',
    { width: 300, height: 56 },
    {},
    { type: 'grid', columns: 2 },
  ),
  'none-box': holder('none-box', { width: 300, height: 56 }, {}, { type: 'none' }),
  'item-size': holder(
    'item-size',
    { width: 300, height: 56 },
    {},
    { gap: 0, itemSize: 100 },
  ),
  'hug-row': holder(
    'hug-row',
    { width: 300, height: 56 },
    { sizing: { width: 'hug', height: 'hug' } },
    { gap: 0 },
  ),
  // A fixed 300-wide parent whose slot holds a `hug-row` (the space a `hug` parent is passed).
  'hug-item-size': holder(
    'hug-item-size',
    { width: 300, height: 56 },
    { sizing: { width: 'hug', height: 'hug' } },
    { gap: 0, itemSize: 100 },
  ),
  'hug-wrap': holder(
    'hug-wrap',
    { width: 300, height: 56 },
    { sizing: { width: 'hug', height: 'hug' } },
    { gap: 0, wrap: 'wrap' },
  ),
  'frame-300': holder('frame-300', { width: 300, height: 56 }, {}, { gap: 0 }),
  'frame-100': holder('frame-100', { width: 100, height: 56 }, {}, { gap: 0 }),
  'px-24': item('px-24', 24),
  'px-30': item('px-30', 30),
  'px-40': item('px-40', 40),
  'px-70': item('px-70', 70),
  'px-80': item('px-80', 80),
  'px-120': item('px-120', 120),
  'px-200': item('px-200', 200),
  'px-250': item('px-250', 250),
  'px-120-tiny': item('px-120-tiny', 120, { minSize: { width: 1, height: 1 } }),
  'hug-120': hugItem('hug-120', 120),
  'root-w1-false': item('root-w1-false', 120, { weight: 1, weightFill: false }),
  'root-w1': item('root-w1', 120, { weight: 1 }),
  'root-false-only': item('root-false-only', 120, { weight: 2, weightFill: false }),
  'floor-48': {
    ...hugItem('floor-48', 20),
    size: { width: 60, height: 40 },
    minSize: { width: 48, height: 8 },
  },
  'cap-100': item('cap-100', 150, {}, { maxWidth: 100 }),
  'fill-item': item('fill-item', 120, { sizing: { width: 'fill', height: 'hug' } }),
  'ellipsis-text': textItem('ellipsis-text', { ellipsis: true, wrap: 'none' }),
  'wrap-text': textItem('wrap-text', {}),
  'icon-24': item('icon-24', 24),
};

const SPEC_JSON = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: SPEC_ID,
  name: 'Weight fill',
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
      `specs/wfill/components/${id}.json`,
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
    packageSpecName: 'wfill.spec.json',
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
    },
    approximateMeasurer,
  );
}

interface Kid {
  readonly type: string;
  readonly own?: ChildLayoutPatch;
}

/** The parent `C` at (100, 100) with the kids `T1…` side by side (column: stacked), each at its type's own size. */
function withKids(parent: string, kids: readonly Kid[], column = false): Project {
  const size = COMPONENTS[parent]?.size as { width: number; height: number };
  let p = add(baseProject(), 'C', parent, box(100, 100, size.width, size.height));
  kids.forEach((kid, i) => {
    const own = COMPONENTS[kid.type]?.size as { width: number; height: number };
    const at = column
      ? box(100, 100 + i * 44, own.width, own.height)
      : box(100 + i * 4, 100, own.width, own.height);
    p = add(p, `T${i + 1}`, kid.type, at, 'C');
    if (kid.own !== undefined) p = setChildLayout(p, `T${i + 1}`, kid.own);
  });
  return p;
}

const arrange = (p: Project, id = 'C') =>
  arrangeMarking(p, catalog, id, approximateMeasurer);
const rectOf = (p: Project, id: string): Rect => marking(p, id).rect;
const widths = (p: Project, ids: readonly string[]): number[] =>
  ids.map((id) => rectOf(p, id).width);
const xs = (p: Project, ids: readonly string[]): number[] =>
  ids.map((id) => rectOf(p, id).x - 100);
const noSpace = (warnings: readonly { text: string }[]): string[] =>
  warnings.map((w) => w.text).filter((t) => t.startsWith('no space left'));

const OFF: ChildLayoutPatch = { weight: 1, weightFill: false };

describe('weightFill: the four targets of decision 7 (a bounded row)', () => {
  it('[A own 120 with weight 1 and weightFill false, B px 24]: A 120, B at 128, 148 left', () => {
    const { project, warnings } = arrange(
      withKids('row-300', [{ type: 'px-120', own: OFF }, { type: 'px-24' }]),
    );
    expect(widths(project, ['T1', 'T2'])).toEqual([120, 24]);
    expect(xs(project, ['T1', 'T2'])).toEqual([0, 128]);
    expect(noSpace(warnings)).toEqual([]);
  });

  it('with weightFill absent or true: A takes 268 and B sits at 276', () => {
    for (const own of [{ weight: 1 }, { weight: 1, weightFill: true }]) {
      const { project } = arrange(
        withKids('row-300', [{ type: 'px-120', own }, { type: 'px-24' }]),
      );
      expect(widths(project, ['T1', 'T2'])).toEqual([268, 24]);
      expect(xs(project, ['T1', 'T2'])).toEqual([0, 276]);
    }
  });

  it('[A own 40, B own 200], weights 1 and 1, both false: shares 150 and 150, so 40 and 150; 110 left', () => {
    const { project } = arrange(
      withKids('row-300-g0', [
        { type: 'px-40', own: OFF },
        { type: 'px-200', own: OFF },
      ]),
    );
    expect(widths(project, ['T1', 'T2'])).toEqual([40, 150]);
    expect(xs(project, ['T1', 'T2'])).toEqual([0, 40]);
  });

  it('with justify space-between the 110 goes between them', () => {
    const { project } = arrange(
      withKids('row-300-between', [
        { type: 'px-40', own: OFF },
        { type: 'px-200', own: OFF },
      ]),
    );
    expect(widths(project, ['T1', 'T2'])).toEqual([40, 150]);
    expect(xs(project, ['T1', 'T2'])).toEqual([0, 150]);
  });

  it('weights 2 and 1, both false, own 250 each: 200 and 100', () => {
    const { project } = arrange(
      withKids('row-300-g0', [
        { type: 'px-250', own: { weight: 2, weightFill: false } },
        { type: 'px-250', own: { weight: 1, weightFill: false } },
      ]),
    );
    expect(widths(project, ['T1', 'T2'])).toEqual([200, 100]);
  });

  it('[A own 40 false, B weight 1 true]: A 40, B 150 (it does not get the 110)', () => {
    const { project } = arrange(
      withKids('row-300-g0', [
        { type: 'px-40', own: OFF },
        { type: 'px-250', own: { weight: 1 } },
      ]),
    );
    expect(widths(project, ['T1', 'T2'])).toEqual([40, 150]);
    expect(xs(project, ['T1', 'T2'])).toEqual([0, 40]);
  });

  it('a hug child takes its content within the share; a fill main axis counts as hug', () => {
    const hug = arrange(withKids('row-300', [{ type: 'hug-120', own: OFF }])).project;
    expect(rectOf(hug, 'T1').width).toBe(120);
    const fill = arrange(withKids('row-300', [{ type: 'fill-item', own: OFF }])).project;
    expect(rectOf(fill, 'T1').width).toBeLessThan(300);
  });

  it('works in a column, on the height', () => {
    const p = withKids(
      'col-300',
      [{ type: 'px-120', own: OFF }, { type: 'px-24' }],
      true,
    );
    const kids = ['T1', 'T2'];
    // The items are wide px boxes: in a column the main axis is the height (40 and 40), so nothing is shared away.
    const { project } = arrange(p);
    expect(kids.map((id) => rectOf(project, id).height)).toEqual([40, 40]);
  });

  it('a second run of the layout on its own output changes nothing', () => {
    const once = arrange(
      withKids('row-300', [{ type: 'px-120', own: OFF }, { type: 'px-24' }]),
    );
    const twice = arrange(once.project);
    expect(twice.project.markings.map((m) => m.rect)).toEqual(
      once.project.markings.map((m) => m.rect),
    );
  });
});

describe('weightFill: the pair of decision 6', () => {
  it('a marking weight without weightFill ignores the root weightFill: false', () => {
    const { project } = arrange(
      withKids('row-300', [
        { type: 'root-false-only', own: { weight: 1 } },
        { type: 'px-24' },
      ]),
    );
    expect(widths(project, ['T1', 'T2'])).toEqual([268, 24]);
  });

  it('a marking without weight reads the root pair (weight and weightFill false)', () => {
    const { project } = arrange(
      withKids('row-300', [{ type: 'root-w1-false' }, { type: 'px-24' }]),
    );
    expect(widths(project, ['T1', 'T2'])).toEqual([120, 24]);
    expect(xs(project, ['T1', 'T2'])).toEqual([0, 128]);
  });

  it('a root weight without weightFill takes its whole share', () => {
    const { project } = arrange(
      withKids('row-300', [{ type: 'root-w1' }, { type: 'px-24' }]),
    );
    expect(widths(project, ['T1', 'T2'])).toEqual([268, 24]);
  });

  it('a marking weightFill false with no weight of its own and no root weight does nothing', () => {
    const plain = arrange(withKids('row-300', [{ type: 'px-120' }, { type: 'px-24' }]));
    const kept = arrange(
      withKids('row-300', [
        { type: 'px-120', own: { weightFill: false } },
        { type: 'px-24' },
      ]),
    );
    expect(kept.project.markings.map((m) => m.rect)).toEqual(
      plain.project.markings.map((m) => m.rect),
    );
    expect(kept.warnings).toEqual(plain.warnings);
  });

  it('a fill main axis (the implicit weight of 1) takes its whole share', () => {
    const { project } = arrange(
      withKids('row-300', [{ type: 'fill-item' }, { type: 'px-24' }]),
    );
    expect(rectOf(project, 'T1').width).toBe(268);
  });
});

describe('weightFill: where it is ignored (decision 9)', () => {
  const same = (parent: string, kind: string): void => {
    it(`${kind}: the same rects as without the key, with no message`, () => {
      const plain = arrange(
        withKids(parent, [{ type: 'px-120', own: { weight: 1 } }, { type: 'px-24' }]),
      );
      const off = arrange(
        withKids(parent, [{ type: 'px-120', own: OFF }, { type: 'px-24' }]),
      );
      expect(off.project.markings.map((m) => m.rect)).toEqual(
        plain.project.markings.map((m) => m.rect),
      );
      expect(off.warnings).toEqual(plain.warnings);
    });
  };
  same('scroll-row', 'a scrolling slot');
  same('grid-box', 'a grid');
  same('none-box', 'a none slot');
  same('item-size', 'a slot with itemSize');
  same('hug-item-size', 'a hug slot with itemSize');
  same('hug-wrap', 'a hug slot with wrap');

  it('no weight at all: the same rects as without the key, no message', () => {
    const plain = arrange(withKids('row-300', [{ type: 'px-120' }, { type: 'px-24' }]));
    const off = arrange(
      withKids('row-300', [
        { type: 'px-120', own: { weightFill: false } },
        { type: 'px-24' },
      ]),
    );
    expect(off.project.markings.map((m) => m.rect)).toEqual(
      plain.project.markings.map((m) => m.rect),
    );
    expect(off.warnings).toEqual([]);
  });
});

describe('weightFill: a hug parent (decision 8)', () => {
  const inFrame = (frameType: string, kids: readonly Kid[]): Project => {
    const size = COMPONENTS[frameType]?.size as { width: number; height: number };
    let p = add(baseProject(), 'F', frameType, box(100, 100, size.width, size.height));
    p = add(p, 'C', 'hug-row', box(100, 100, 200, 56), 'F');
    kids.forEach((kid, i) => {
      const own = COMPONENTS[kid.type]?.size as { width: number; height: number };
      p = add(
        p,
        `T${i + 1}`,
        kid.type,
        box(100 + i * 4, 100, own.width, own.height),
        'C',
      );
      if (kid.own !== undefined) p = setChildLayout(p, `T${i + 1}`, kid.own);
    });
    return p;
  };

  it('passed 300 with [own 30, own 70], each weight 1 and false: 30 and 70, content 100', () => {
    const { project } = arrange(
      inFrame('frame-300', [
        { type: 'px-30', own: OFF },
        { type: 'px-70', own: OFF },
      ]),
      'F',
    );
    expect(widths(project, ['T1', 'T2'])).toEqual([30, 70]);
    expect(rectOf(project, 'C').width).toBe(100);
  });

  it('passed 100 with [own 80, own 80]: 50 and 50, content 100', () => {
    const { project } = arrange(
      inFrame('frame-100', [
        { type: 'px-80', own: OFF },
        { type: 'px-80', own: OFF },
      ]),
      'F',
    );
    expect(widths(project, ['T1', 'T2'])).toEqual([50, 50]);
    expect(rectOf(project, 'C').width).toBe(100);
  });

  it('a tree root on the canvas (unbounded): the child takes its own size', () => {
    let p = add(baseProject(), 'C', 'hug-row', box(100, 100, 200, 56));
    p = add(p, 'T1', 'px-80', box(100, 100, 80, 40), 'C');
    p = setChildLayout(p, 'T1', OFF);
    p = add(p, 'T2', 'px-70', box(180, 100, 70, 40), 'C');
    p = setChildLayout(p, 'T2', OFF);
    const { project } = arrange(p);
    expect(widths(project, ['T1', 'T2'])).toEqual([80, 70]);
    expect(rectOf(project, 'C').width).toBe(150);
  });
});

describe('weightFill: the text wrap and ellipsis (decision 11)', () => {
  const textRow = (text: string, own?: ChildLayoutPatch): Project =>
    withKids('row-300', [
      { type: text, ...(own === undefined ? {} : { own }) },
      { type: 'icon-24' },
    ]);

  it('without a weight the ellipsis text takes the whole content and the icon gets no space', () => {
    const { project, warnings } = arrange(textRow('ellipsis-text'));
    expect(noSpace(warnings)).toEqual(['no space left for icon-24']);
    expect(rectOf(project, 'T1').width).toBeGreaterThan(268);
  });

  it('with weight 1 and weightFill false the text is cut at its share and the icon sits right after', () => {
    const { project, warnings } = arrange(textRow('ellipsis-text', OFF));
    expect(rectOf(project, 'T1').width).toBe(268);
    expect(rectOf(project, 'T2').x - 100).toBe(276);
    expect(rectOf(project, 'T2').width).toBe(24);
    expect(noSpace(warnings)).toEqual([]);
  });

  it('a wrapping hug text measures min(single line, share)', () => {
    const { project } = arrange(textRow('wrap-text', OFF));
    expect(rectOf(project, 'T1').width).toBeLessThanOrEqual(268);
  });
});

describe('weightFill: floors, caps and the warning (decisions 12, 13)', () => {
  it('a floor of 48 over a 20 content takes 48, alone in a content of 300', () => {
    const { project } = arrange(withKids('row-300', [{ type: 'floor-48', own: OFF }]));
    expect(rectOf(project, 'T1').width).toBe(48);
  });

  it('a cap of 100 over a 150 content takes 100', () => {
    const { project } = arrange(withKids('row-300', [{ type: 'cap-100', own: OFF }]));
    expect(rectOf(project, 'T1').width).toBe(100);
  });

  it('a weightFill false child with a share of 0 gets the warning; a true one never does', () => {
    // An unweighted 300 px child leaves no space; the gap eats the rest.
    const off = arrange(
      withKids('row-300', [
        { type: 'px-250' },
        { type: 'px-200' },
        { type: 'px-120-tiny', own: OFF },
      ]),
    );
    expect(noSpace(off.warnings)).toContain('no space left for px-120-tiny');
    const on = arrange(
      withKids('row-300', [
        { type: 'px-250' },
        { type: 'px-200' },
        { type: 'px-120-tiny', own: { weight: 1 } },
      ]),
    );
    expect(noSpace(on.warnings)).toEqual([]);
  });
});

describe('weightFill: Fit and the undo entry (decision 18)', () => {
  it('fitMarking leaves a weighted axis alone whatever its weightFill', () => {
    const p = arrange(
      withKids('row-300', [{ type: 'hug-120', own: OFF }, { type: 'px-24' }]),
    ).project;
    const fitted = fitMarking(p, catalog, 'T1', approximateMeasurer);
    expect(rectOf(fitted, 'T1').width).toBe(rectOf(p, 'T1').width);
  });

  it('a change of weightFill lays the tree out in the same undo entry', () => {
    const store = createProjectStore({
      now: () => '2026-10-01T00:00:00.000Z',
      layout: createLayoutHook({
        catalog: () => catalog,
        measure: () => approximateMeasurer,
      }),
    });
    let n = 0;
    const actions = createProjectActions(store, {
      newId: () => `N${++n}`,
      components: () => catalog,
      measure: () => approximateMeasurer,
    });
    const p = arrange(
      withKids('row-300', [{ type: 'px-120', own: { weight: 1 } }, { type: 'px-24' }]),
    ).project;
    store.load(p);
    expect(rectOf(store.project.value as Project, 'T1').width).toBe(268);
    expect(actions.setChildLayout('T1', { weightFill: false }).ok).toBe(true);
    const now = store.project.value as Project;
    expect(rectOf(now, 'T1').width).toBe(120);
    expect(rectOf(now, 'T2').x - 100).toBe(128);
    expect(store.undo()).toBe(true);
    expect(store.canUndo.value).toBe(false);
    expect(rectOf(store.project.value as Project, 'T1').width).toBe(268);
  });
});
