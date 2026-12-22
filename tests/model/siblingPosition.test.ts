// A4 (#5544, decision 22 of #5491): `$sibling.index`, `count`, `first` and `last` in the drawing. The siblings are the
// markings with the same parent and the same slot, in array order; a root has none and an expression takes its `default`.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { parseComponent } from '../../src/model/components/parseComponent';
import { walk, type TextNode } from '../../src/model/components/scene';
import { siblingPositionsOfList } from '../../src/model/components/sibling';
import { siblingPositionOf } from '../../src/model/siblingPosition';
import { emptyProject } from './fixtures';

type Json = Record<string, unknown>;
const SPEC_ID = 'sib';
const SPEC_FILE = 'specs/sib/sib.spec.json';

const text = (name: string, expr: unknown): Json => ({
  type: 'text',
  name,
  text: expr,
  width: 'hug',
});

/** An item that writes its position; `none` is what a root (no siblings) falls back to. */
const ITEM: Json = {
  format: 'mapping-component',
  formatVersion: 5,
  id: 'item',
  name: 'Item',
  size: { width: 60, height: 20 },
  template: {
    type: 'frame',
    layout: { type: 'column' },
    children: [
      text('index', { $field: '$sibling.index', default: 'none' }),
      text('count', { $field: '$sibling.count', default: 'none' }),
      text('first', {
        $if: { $field: '$sibling.first' },
        then: 'first',
        else: 'notfirst',
      }),
      text('last', {
        $if: { $field: '$sibling.last' },
        then: 'last',
        else: 'notlast',
      }),
    ],
  },
};

const BAR: Json = {
  format: 'mapping-component',
  formatVersion: 5,
  id: 'bar',
  name: 'Bar',
  size: { width: 400, height: 200 },
  template: {
    type: 'frame',
    layout: { type: 'row' },
    children: [
      { type: 'slot', id: 'left', name: 'left', width: 'fill', height: 'fill' },
      { type: 'slot', id: 'right', name: 'right', width: 'fill', height: 'fill' },
    ],
  },
};

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 21,
  id: SPEC_ID,
  name: 'Siblings',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'bar',
          name: 'Bar',
          component: 'components/bar.json',
          fields: [],
          slots: [
            { id: 'left', name: 'Left', accepts: ['item'] },
            { id: 'right', name: 'Right', accepts: ['item'] },
          ],
        },
        { id: 'item', name: 'Item', component: 'components/item.json', fields: [] },
      ],
    },
  ],
};

function catalogOf(item: Json = ITEM): ComponentCatalog {
  const parsed = parseSpec(SPEC);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const texts = new Map([
    ['specs/sib/components/bar.json', JSON.stringify(BAR)],
    ['specs/sib/components/item.json', JSON.stringify(item)],
  ]);
  const loaded = loadSpecComponents(parsed.spec, SPEC_FILE, 1, (path) => texts.get(path));
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SPEC_ID, loaded]]);
}

const catalog = catalogOf();

function projectOf(): Project {
  const parsed = parseSpec(SPEC);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let n = 0;
  const p = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'sib.spec.json',
  });
  return addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 800 });
}

function add(
  p: Project,
  id: string,
  typeId: string,
  extra: Partial<NewComponentArgs> = {},
  cat: ComponentCatalog = catalog,
): Project {
  return addComponentMarking(
    p,
    cat,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId,
      rect: { x: 50, y: 50, width: 60, height: 20 },
      ...extra,
    },
    approximateMeasurer,
  );
}

/** The bar `B` with `left` holding L1..L3, `right` holding R1. */
function scene(cat: ComponentCatalog = catalog): Project {
  let p = add(
    projectOf(),
    'B',
    'bar',
    { rect: { x: 0, y: 0, width: 400, height: 200 } },
    cat,
  );
  for (const [id, slot] of [
    ['L1', 'left'],
    ['L2', 'left'],
    ['L3', 'left'],
    ['R1', 'right'],
  ] as const)
    p = add(p, id, 'item', { parentId: 'B', slot }, cat);
  return p;
}

/** What the marking drew in each named text node. */
function drawn(
  p: Project,
  id: string,
  cat: ComponentCatalog = catalog,
): Record<string, string> {
  const drawing = createDrawingCache()(p, cat, approximateMeasurer, 0).get(id);
  if (drawing === undefined) throw new Error(`no drawing for ${id}`);
  const out: Record<string, string> = {};
  for (const node of walk(drawing.root))
    if (node.type === 'text' && node.name !== undefined)
      out[node.name] = (node as TextNode).text;
  return out;
}

describe('siblingPositionOf', () => {
  it('numbers the children of one slot from 0, in array order, with the last one marked', () => {
    const p = scene();
    expect(siblingPositionOf(p, 'L1')).toEqual({
      index: 0,
      count: 3,
      first: true,
      last: false,
    });
    expect(siblingPositionOf(p, 'L2')).toEqual({
      index: 1,
      count: 3,
      first: false,
      last: false,
    });
    expect(siblingPositionOf(p, 'L3')).toEqual({
      index: 2,
      count: 3,
      first: false,
      last: true,
    });
  });

  it('counts a child of another slot of the same parent apart', () => {
    expect(siblingPositionOf(scene(), 'R1')).toEqual({
      index: 0,
      count: 1,
      first: true,
      last: true,
    });
  });

  it('gives a root and an unknown marking nothing', () => {
    const p = scene();
    expect(siblingPositionOf(p, 'B')).toBeUndefined();
    expect(siblingPositionOf(p, 'none')).toBeUndefined();
  });

  it('follows a group that grows, with what the list of its parent gives', () => {
    const before = scene();
    const grown = add(before, 'L4', 'item', { parentId: 'B', slot: 'left' });
    for (const p of [before, grown]) {
      const all = siblingPositionsOfList(p.markings.filter((m) => m.parentId === 'B'));
      for (const id of all.keys()) expect(siblingPositionOf(p, id)).toEqual(all.get(id));
    }
    expect(siblingPositionOf(before, 'L3')?.last).toBe(true);
    expect(siblingPositionOf(grown, 'L3')?.last).toBe(false);
  });
});

describe('$sibling.* in the drawing', () => {
  it('draws index 0, 1, 2 and `last` only on the third of one slot', () => {
    const p = scene();
    expect(drawn(p, 'L1')).toEqual({
      index: '0',
      count: '3',
      first: 'first',
      last: 'notlast',
    });
    expect(drawn(p, 'L2')).toMatchObject({
      index: '1',
      first: 'notfirst',
      last: 'notlast',
    });
    expect(drawn(p, 'L3')).toMatchObject({ index: '2', first: 'notfirst', last: 'last' });
  });

  it('draws the other slot apart', () => {
    expect(drawn(scene(), 'R1')).toEqual({
      index: '0',
      count: '1',
      first: 'first',
      last: 'last',
    });
  });

  it('gives a root the empty fields: the `default` applies', () => {
    const p = add(projectOf(), 'X', 'item');
    expect(drawn(p, 'X')).toEqual({
      index: 'none',
      count: 'none',
      first: 'notfirst',
      last: 'notlast',
    });
  });

  it('redraws only what moved: adding a sibling changes the count of its group and keeps the other slot', () => {
    const cache = createDrawingCache();
    const before = cache(scene(), catalog, approximateMeasurer, 0);
    const after = cache(
      add(scene(), 'L4', 'item', { parentId: 'B', slot: 'left' }),
      catalog,
      approximateMeasurer,
      0,
    );
    expect(after.get('L1')).not.toBe(before.get('L1'));
    expect(after.get('R1')).toBe(before.get('R1'));
  });

  it('stays memoized per tree: the same project gives the same drawings', () => {
    const cache = createDrawingCache();
    const p = scene();
    const first = cache(p, catalog, approximateMeasurer, 0);
    expect(cache(p, catalog, approximateMeasurer, 0)).toBe(first);
  });
});

describe('the version gate', () => {
  const file = (formatVersion: number, cited = '$sibling.index'): unknown => ({
    ...ITEM,
    formatVersion,
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [text('t', { $field: cited, default: '' })],
    },
  });

  it('is allowed in formatVersion 5', () => {
    expect(parseComponent(file(5)).ok).toBe(true);
  });

  it('is `only allowed with formatVersion 5` before it', () => {
    const result = parseComponent(file(4));
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors.join('\n')).toContain('only allowed with formatVersion 5');
  });

  it('refuses a name that does not exist', () => {
    const result = parseComponent(file(5, '$sibling.foo'));
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors.join('\n')).toContain('field does not exist: $sibling.foo');
  });
});
