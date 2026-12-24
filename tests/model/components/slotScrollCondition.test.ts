// SC1 (#5696, stage #5674): `layout.scroll` by condition, from component formatVersion 8: parse, resolved layout and the
// materialized layout of the child markings.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createDrawingCache,
  layoutAfterOperation,
  layoutTrees,
  type Project,
} from '../../../src/model';
import { resolveSlotLayout } from '../../../src/model/components/arrange';
import {
  COMPONENT_FORMAT,
  COMPONENT_FORMAT_VERSION_SCROLL_CONDITION as VERSION,
  type SlotTemplate,
} from '../../../src/model/components/componentFormat';
import { validateComponent } from '../../../src/model/components/parseComponent';
import { addSized, libraryWith, rectOf } from '../../support/materializedSizeLibrary';

type Json = Record<string, unknown>;
const PATH = 'template.children[0].layout.scroll';
const SCROLLS = { $eq: ['mode', 'scroll'] };
const OLD = `${PATH}: only allowed with formatVersion ${VERSION}`;

function file(layout: Json, formatVersion: number = VERSION): Json {
  return {
    format: COMPONENT_FORMAT,
    formatVersion,
    id: 'c',
    name: 'C',
    size: { width: 300, height: 100 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [{ type: 'slot', id: 'items', layout }],
    },
  };
}
const issues = (layout: Json, version: number = VERSION): string[] =>
  validateComponent(file(layout, version) as never);

describe('scroll by condition: validation', () => {
  it('accepts a boolean expression on a row, a column and a grid slot', () => {
    expect(issues({ type: 'row', scroll: SCROLLS })).toEqual([]);
    expect(issues({ type: 'column', scroll: { $field: 'on' } })).toEqual([]);
    expect(
      issues({
        type: 'grid',
        columns: 2,
        scroll: { $or: [SCROLLS, { $not: { $has: 'mode' } }] },
      }),
    ).toEqual([]);
    expect(
      issues({
        type: { $if: SCROLLS, then: 'row', else: 'column' },
        scroll: { $and: [SCROLLS, { $has: 'mode' }] },
      }),
    ).toEqual([]);
  });

  it('is only allowed from the new version; a literal stays valid from 4', () => {
    expect(issues({ type: 'row', scroll: SCROLLS }, VERSION - 1)).toEqual([OLD]);
    expect(issues({ type: 'row', scroll: true }, 4)).toEqual([]);
  });

  it('keeps the literal rules', () => {
    expect(issues({ type: 'row', scroll: 'true' })).toEqual([
      `${PATH}: expected true or false`,
    ]);
    expect(issues({ type: 'none', scroll: SCROLLS })).toContain(
      `${PATH}: scroll needs a row, column or grid layout`,
    );
    const onFrame = file({ type: 'row' });
    (onFrame.template as Json).layout = { type: 'row', scroll: SCROLLS };
    expect(validateComponent(onFrame as never)).toContain(
      'template.layout.scroll: scroll is only valid on a slot',
    );
  });

  it('refuses a condition on a frame grid and on a repeat grid', () => {
    const grid = { type: 'grid', columns: 2, scroll: SCROLLS };
    const onFrame = file({ type: 'row' });
    (onFrame.template as Json).layout = grid;
    expect(validateComponent(onFrame as never)).toEqual([
      'template.layout.scroll: scroll is only valid on a slot',
    ]);
    const onRepeat = file({ type: 'row' });
    (onRepeat.template as Json).children = [
      { type: 'repeat', count: 2, layout: grid, template: { type: 'frame' } },
    ];
    expect(validateComponent(onRepeat as never)).toContain(
      'template.children[0].layout.scroll: scroll is only valid on a slot',
    );
  });

  it('refuses a malformed condition', () => {
    expect(issues({ type: 'row', scroll: { $eq: 'mode' } })).not.toEqual([]);
  });
});

describe('scroll by condition: the resolved layout', () => {
  const resolved = (layout: Json, values: Record<string, string>) =>
    resolveSlotLayout(
      { type: 'slot', layout } as unknown as SlotTemplate,
      values,
      VERSION,
    ).scroll;

  it("is evaluated with the instance's values, `false` by default", () => {
    expect(resolved({ type: 'row', scroll: SCROLLS }, { mode: 'scroll' })).toBe(true);
    expect(resolved({ type: 'row', scroll: SCROLLS }, { mode: 'fixed' })).toBeUndefined();
    expect(resolved({ type: 'row', scroll: SCROLLS }, {})).toBeUndefined();
  });

  it('is still ignored with wrap and with a `none` type', () => {
    const values = { mode: 'scroll' };
    expect(
      resolved({ type: 'row', wrap: 'wrap', scroll: SCROLLS }, values),
    ).toBeUndefined();
    expect(
      resolved(
        { type: { $if: SCROLLS, then: 'none', else: 'row' }, scroll: SCROLLS },
        values,
      ),
    ).toBeUndefined();
  });
});

// A 200-wide `row` box that scrolls when its `mode` field says so, with two 300-wide `hug` children.
const box = (component: Json): Json => {
  const template = component.template as Json;
  const slot = (template.children as Json[])[0] as Json;
  return {
    ...component,
    formatVersion: VERSION,
    sizing: { width: 200, height: 'hug' },
    template: {
      ...template,
      children: [
        { ...slot, layout: { type: 'row', gap: 0, padding: 0, scroll: SCROLLS } },
      ],
    },
  };
};
const wide = (component: Json): Json => ({
  ...component,
  template: {
    type: 'frame',
    layout: { type: 'row' },
    children: [{ type: 'rect', width: 300, height: 20, fill: '#000000' }],
  },
});
const withMode = (spec: Json): Json => {
  const layers = spec.layers as { annotationTypes: Json[] }[];
  const type = layers[0]?.annotationTypes.find((t) => t.id === 'box') as {
    fields: Json[];
  };
  type.fields.push({ key: 'mode', type: 'string' });
  return spec;
};
const lib = libraryWith({ box, label: wide }, { spec: withMode });

function tree(mode: string): Project {
  const at = { x: 0, y: 0, width: 40, height: 24 };
  let p = addSized(lib, lib.base, 'B', 'box', at, { values: { mode } });
  p = addSized(lib, p, 'ONE', 'label', at, { parentId: 'B' });
  p = addSized(lib, p, 'TWO', 'label', at, { parentId: 'B' });
  return layoutTrees(p, lib.catalog, approximateMeasurer).project;
}
const widths = (p: Project) => ['ONE', 'TWO'].map((id) => rectOf(p, id).width);
function setMode(before: Project, mode: string): Project {
  const after: Project = {
    ...before,
    annotations: before.annotations.map((a) =>
      a.id === 'A_B' ? { ...a, values: { ...a.values, mode } } : a,
    ),
  };
  return layoutAfterOperation(before, after, lib.catalog, approximateMeasurer).project;
}

describe('scroll by condition: the child markings', () => {
  it('keep their size in the scrolling row and are cut in the other one', () => {
    expect(widths(tree('scroll'))).toEqual([300, 300]);
    const cut = widths(tree('fixed'));
    expect(cut[0]).toBe(200);
    expect(cut[1]).toBeLessThan(300);
  });

  it('are laid out again when the cited field changes', () => {
    const fixed = tree('fixed');
    const scrolled = setMode(fixed, 'scroll');
    expect(widths(scrolled)).toEqual([300, 300]);
    expect(widths(setMode(scrolled, 'fixed'))).toEqual(widths(fixed));
  });

  it('raise no overflow in the scrolling row', () => {
    const overflow = (mode: string): boolean =>
      createDrawingCache()(tree(mode), lib.catalog, approximateMeasurer, 0).get('B')!
        .overflow;
    expect(overflow('scroll')).toBe(false);
  });
});
