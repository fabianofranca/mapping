// Decision 28 of #5491 (B2, the rule, items 1 to 3): Arrange gives a `fill-max` axis the space the slot passes, in
// children order, never as a weight; Fit leaves it alone.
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
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
  type Rect,
} from '../../src/model';
import { emptyProject, marking } from './fixtures';

type Json = Record<string, unknown>;

const SPEC_ID = 'fillmax';
const SPEC_FILE = 'specs/fillmax/fillmax.spec.json';
const FORMAT_VERSION = 5;

const frame = (children: Json[], extra: Json = {}): Json => ({
  type: 'frame',
  layout: { type: 'none' },
  fill: '#EEEEEE',
  children,
  ...extra,
});

/** A container whose slot is a `row` with no padding and a gap of 8. */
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

function item(
  id: string,
  extra: Json = {},
  children: Json[] = [],
  root: Json = {},
): Json {
  return {
    format: 'mapping-component',
    formatVersion: FORMAT_VERSION,
    id,
    name: id,
    size: { width: 40, height: 40 },
    minSize: { width: 24, height: 24 },
    ...extra,
    template: frame(children, { fill: '#7C3AED', ...root }),
  };
}

const COMPONENTS: Record<string, Json> = {
  'row-328': holder('row-328', { width: 328, height: 56 }),
  'col-328': holder('col-328', { width: 56, height: 328 }, {}, { type: 'column' }),
  'hug-row': holder(
    'hug-row',
    { width: 300, height: 56 },
    { sizing: { width: 'hug', height: 'hug' } },
  ),
  'grid-box': holder(
    'grid-box',
    { width: 328, height: 56 },
    {},
    { type: 'grid', columns: 1 },
  ),
  'none-box': holder('none-box', { width: 328, height: 56 }, {}, { type: 'none' }),
  'fill-max': item('fill-max', { sizing: { width: 'fill-max', height: 'fill-max' } }),
  'fill-only': item('fill-only', { sizing: { width: 'fill', height: 'fill' } }),
  'capped-max': item(
    'capped-max',
    { sizing: { width: 'fill-max', height: 'fill-max' } },
    [],
    { maxWidth: 100 },
  ),
  'wrap-row': holder('wrap-row', { width: 328, height: 120 }, {}, { wrap: 'wrap' }),
  'bad-weight': item('bad-weight', {
    sizing: { width: 'fill-max', height: 'fill-max' },
    weight: { $field: 'nope' },
  }),
  'fixed-item': item('fixed-item'),
  'sibling-item': item('sibling-item'),
  // Their `sizing` asks for nothing on one axis, as a spacer of width or height 0.
  'spacer-w': item('spacer-w', {
    minSize: undefined,
    sizing: { width: { $field: 'gap', default: 0 }, height: 'fill' },
  }),
  'spacer-h': item('spacer-h', {
    minSize: undefined,
    sizing: { width: 'fill', height: { $field: 'gap', default: 0 } },
  }),
  'hug-text': item(
    'hug-text',
    { minSize: undefined, sizing: { width: 'hug', height: 'hug' } },
    [
      {
        type: 'text',
        text: 'Hello',
        font: { size: 14, lineHeight: 20 },
        anchors: { left: 0, top: 0 },
      },
    ],
  ),
  // Intrinsic sizes ask for their content, as `hug` does.
  ...Object.fromEntries(
    (['min-content', 'max-content'] as const).map((size) => [
      `${size}-text`,
      item(
        `${size}-text`,
        { minSize: undefined, sizing: { width: size, height: 'hug' } },
        [
          {
            type: 'text',
            text: 'Hello',
            font: { size: 14, lineHeight: 20 },
            anchors: { left: 0, top: 0 },
          },
        ],
      ),
    ]),
  ),
  'hug-empty': item('hug-empty', {
    minSize: undefined,
    sizing: { width: 'hug', height: 'hug' },
  }),
  // `fill-max` wide, `hug` tall: Fit may only touch the height.
  'max-hug': item('max-hug', { sizing: { width: 'fill-max', height: 'hug' } }, [
    {
      type: 'text',
      text: 'Hello',
      font: { size: 14, lineHeight: 20 },
      anchors: { left: 0, top: 10 },
    },
  ]),
  // A fixed 60-wide content measure to count in a `hug` parent.
  'max-content': item(
    'max-content',
    { sizing: { width: 'fill-max', height: 'fill-max' } },
    [
      {
        type: 'text',
        text: 'Hello',
        font: { size: 14, lineHeight: 20 },
        anchors: { left: 0, top: 0 },
      },
    ],
  ),
};

const SPEC_JSON = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: SPEC_ID,
  name: 'Fill max',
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
      `specs/fillmax/components/${id}.json`,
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
    packageSpecName: 'fillmax.spec.json',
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
  const size = column ? box(100, 100, 56, 328) : box(100, 100, 328, 56);
  let p = add(baseProject(), 'C', parent, size);
  kids.forEach((typeId, i) => {
    const at = column ? box(100, 100 + i * 44, 40, 40) : box(100 + i * 44, 100, 40, 40);
    p = add(p, `T${i + 1}`, typeId, at, 'C');
  });
  return p;
}

const arrange = (p: Project) => arrangeMarking(p, catalog, 'C', approximateMeasurer);
const rectOf = (p: Project, id: string): Rect => marking(p, id).rect;

describe('arrangeMarking: a fill-max main axis takes the space in order (decision 28)', () => {
  it('before a sibling in a row 328 wide it takes 328 and the sibling one pixel, with a warning', () => {
    const { project, warnings } = arrange(
      withKids('row-328', ['fill-max', 'sibling-item']),
    );
    expect(rectOf(project, 'T1').width).toBe(328);
    expect(rectOf(project, 'T2').width).toBe(1);
    expect(warnings.map((w) => w.text)).toContain('no space left for sibling-item');
  });

  it('the same in a column, on the height', () => {
    const { project, warnings } = arrange(
      withKids('col-328', ['fill-max', 'sibling-item'], true),
    );
    expect(rectOf(project, 'T1').height).toBe(328);
    expect(rectOf(project, 'T2').height).toBe(1);
    expect(warnings.map((w) => w.text)).toContain('no space left for sibling-item');
  });

  it('after a fixed sibling it takes what is left after it and the gap', () => {
    const { project, warnings } = arrange(
      withKids('row-328', ['fixed-item', 'fill-max']),
    );
    expect(rectOf(project, 'T1').width).toBe(40);
    expect(rectOf(project, 'T2').width).toBe(280);
    expect(
      warnings.map((w) => w.text).filter((t) => t.startsWith('no space left')),
    ).toEqual([]);
  });

  it('is never weighted: it does not share the space with a fill sibling', () => {
    const { project } = arrange(withKids('row-328', ['fill-max', 'fill-only']));
    expect(rectOf(project, 'T1').width).toBe(328);
    // The weighted sibling gets nothing to share and keeps its floor (`minSize` 24), as the rule says.
    expect(rectOf(project, 'T2').width).toBe(24);
  });

  it('a second run of the layout on its own output changes nothing', () => {
    const once = arrange(withKids('row-328', ['fixed-item', 'fill-max']));
    const twice = arrange(once.project);
    expect(twice.project.markings.map((m) => m.rect)).toEqual(
      once.project.markings.map((m) => m.rect),
    );
  });

  it('in a hug slot it counts by its content', () => {
    const { project } = arrange(withKids('hug-row', ['max-content']));
    const kid = rectOf(project, 'T1');
    expect(kid.width).toBeGreaterThan(1);
    expect(kid.width).toBeLessThan(100);
    expect(rectOf(project, 'C').width).toBe(kid.width);
  });

  it('in a grid cell it equals fill', () => {
    const max = arrange(withKids('grid-box', ['fill-max'])).project;
    const fill = arrange(withKids('grid-box', ['fill-only'])).project;
    expect(rectOf(max, 'T1')).toEqual(rectOf(fill, 'T1'));
    expect(rectOf(max, 'T1').width).toBe(328);
  });

  it('in a none box it equals fill', () => {
    const max = arrange(withKids('none-box', ['fill-max'])).project;
    const fill = arrange(withKids('none-box', ['fill-only'])).project;
    expect(rectOf(max, 'T1')).toEqual(rectOf(fill, 'T1'));
  });

  it('outside a slot it takes the room, as fill does', () => {
    const only = (typeId: string) =>
      arrange(
        add(
          add(baseProject(), 'C', 'row-328', box(100, 100, 328, 56)),
          'F',
          typeId,
          box(500, 100, 40, 40),
        ),
      ).project;
    const max = only('fill-max');
    const fill = only('fill-only');
    expect(rectOf(max, 'F')).toEqual(rectOf(fill, 'F'));
  });

  it('fitMarking leaves the fill-max axis alone', () => {
    const p = arrange(withKids('row-328', ['max-hug'])).project;
    const fitted = fitMarking(p, catalog, 'T1', approximateMeasurer);
    expect(rectOf(p, 'T1').width).toBe(328);
    expect(rectOf(fitted, 'T1').width).toBe(328);
  });

  it('the root maxWidth caps it and the sibling gets what the cap leaves', () => {
    const { project } = arrange(withKids('row-328', ['capped-max', 'sibling-item']));
    expect(rectOf(project, 'T1').width).toBe(100);
    expect(rectOf(project, 'T2').width).toBe(40);
  });

  it('in a wrap slot it equals fill (the ordered rule needs no wrap)', () => {
    const max = arrange(withKids('wrap-row', ['fill-max', 'fill-max'])).project;
    const fill = arrange(withKids('wrap-row', ['fill-only', 'fill-only'])).project;
    expect(rectOf(max, 'T1')).toEqual(rectOf(fill, 'T1'));
    expect(rectOf(max, 'T2')).toEqual(rectOf(fill, 'T2'));
  });

  it('an ignored invalid weight leaves it fill-max: the parent owns both axes', () => {
    const p = arrange(withKids('row-328', ['bad-weight'])).project;
    expect(rectOf(p, 'T1').width).toBe(328);
    // Both axes belong to the parent: there is nothing for Fit to change.
    expect(() => fitMarking(p, catalog, 'T1', approximateMeasurer)).toThrow(
      /not-fittable/,
    );
  });
});

// Decision 11 of #5702 (#5703): a child that asks for no space on the axis gets no warning, as in Compose.
describe('arrangeMarking: a child that asks for no space is passed one pixel without a warning', () => {
  const noSpaceWarnings = (warnings: readonly { readonly text: string }[]) =>
    warnings.map((w) => w.text).filter((t) => t.startsWith('no space left for'));

  /** A `fill-max` child and then a spacer whose `sizing` asks for 0 on the slot's axis. */
  function withSpacer(parent: string, column: boolean): Project {
    const size = column ? box(100, 100, 56, 328) : box(100, 100, 328, 56);
    let p = add(baseProject(), 'C', parent, size);
    p = add(p, 'T1', 'fill-max', box(100, 100, 40, 40), 'C');
    const spacer = column ? box(100, 144, 40, 1) : box(144, 100, 1, 40);
    return add(p, 'T2', column ? 'spacer-h' : 'spacer-w', spacer, 'C');
  }

  it('in a row, on the width', () => {
    const { project, warnings } = arrange(withSpacer('row-328', false));
    expect(rectOf(project, 'T1').width).toBe(328);
    expect(rectOf(project, 'T2').width).toBe(1);
    expect(noSpaceWarnings(warnings)).toEqual([]);
  });

  it('in a column, on the height', () => {
    const { project, warnings } = arrange(withSpacer('col-328', true));
    expect(rectOf(project, 'T1').height).toBe(328);
    expect(rectOf(project, 'T2').height).toBe(1);
    expect(noSpaceWarnings(warnings)).toEqual([]);
  });

  it('a hug child squeezed to one pixel still asks for its content, so it warns', () => {
    const { project, warnings } = arrange(withKids('row-328', ['fill-max', 'hug-text']));
    expect(rectOf(project, 'T2').width).toBe(1);
    expect(noSpaceWarnings(warnings)).toEqual(['no space left for hug-text']);
  });

  it.each(['min-content-text', 'max-content-text'])(
    'a %s child squeezed to one pixel still asks for its content, so it warns',
    (typeId) => {
      const { project, warnings } = arrange(withKids('row-328', ['fill-max', typeId]));
      expect(rectOf(project, 'T2').width).toBe(1);
      expect(noSpaceWarnings(warnings)).toEqual([`no space left for ${typeId}`]);
    },
  );

  it('an empty hug child asks for nothing at density 3 too', () => {
    const p = withKids('row-328', ['fill-max', 'hug-empty']);
    const dense = {
      ...p,
      containers: p.containers.map((c) => ({ ...c, density: 3 })),
    };
    expect(noSpaceWarnings(arrange(dense).warnings)).toEqual([]);
  });
});
