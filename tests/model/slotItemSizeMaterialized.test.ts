// C2 (#5137, delivery #5128, decision 26): a carousel slot (`clip`, `itemSize`) in the materialized layout: the child
// markings get the slot's inner width, their `hug` height measured at it, the overflow is intended.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  childrenOutOfTheirSlot,
  createDrawingCache,
  layoutAfterOperation,
  layoutTrees,
} from '../../src/model';
import type { Project } from '../../src/model';
import {
  addSized,
  libraryWith,
  rectOf,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';

type Json = Record<string, unknown>;

const LONG =
  'The quick brown fox jumps over the lazy dog while the sun sets behind the hills and the river runs quietly past the old stone bridge near the village market square today';

const carousel =
  (itemSize: unknown, width: number | 'hug' = 300, layout: Json = {}) =>
  (component: Json): Json => {
    const template = component.template as Json;
    const slot = (template.children as Json[])[0] as Json;
    return {
      ...component,
      sizing: { width, height: 'hug' },
      template: {
        ...template,
        children: [
          {
            ...slot,
            clip: true,
            layout: { type: 'row', gap: 8, padding: 0, itemSize, ...layout },
          },
        ],
      },
    };
  };
const plainColumn = (component: Json): Json => {
  const template = component.template as Json;
  const slot = (template.children as Json[])[0] as Json;
  return {
    ...component,
    sizing: { width: 300, height: 'hug' },
    template: {
      ...template,
      children: [{ ...slot, layout: { type: 'column', gap: 0, padding: 0 } }],
    },
  };
};
const fillHug = (component: Json): Json => ({
  ...component,
  sizing: { width: 'fill', height: 'hug' },
});

const build = (l: SizeLibrary): Project => {
  let p = addSized(l, l.base, 'B', 'box', { x: 0, y: 0, width: 120, height: 60 });
  const add = (
    id: string,
    typeId: 'label' | 'sized' | 'bar',
    values: Record<string, string | number>,
  ) => {
    p = addSized(
      l,
      p,
      id,
      typeId,
      { x: 0, y: 0, width: 40, height: 24 },
      {
        parentId: 'B',
        values,
      },
    );
  };
  add('LONG', 'label', { text: LONG });
  add('S', 'sized', { w: 50, h: 30 });
  add('SHORT', 'label', { text: 'Short' });
  return p;
};
const lib = (box: (c: Json) => Json, label?: (c: Json) => Json) =>
  libraryWith(label === undefined ? { box } : { box, label }, {
    container: { width: 2000, height: 852 },
  });
const laid = (l: SizeLibrary, p: Project = build(l)) =>
  layoutTrees(p, l.catalog, approximateMeasurer);

/** What the long label measures at 300 px: the same labels `fill × hug` in a fixed 300 column. */
function control(): number {
  const l = lib(plainColumn, fillHug);
  return rectOf(laid(l).project, 'LONG').height;
}

describe('a carousel slot with `itemSize: "fill"`', () => {
  it('gives each child the slot width, the `hug` height measured at it, placed with the gap', () => {
    const { project } = laid(lib(carousel('fill')));
    expect(['LONG', 'S', 'SHORT'].map((id) => rectOf(project, id).width)).toEqual([
      300, 300, 300,
    ]);
    expect(rectOf(project, 'LONG').height).toBe(control());
    expect(rectOf(project, 'SHORT').height).toBeLessThan(rectOf(project, 'LONG').height);
    const xs = ['LONG', 'S', 'SHORT'].map((id) => rectOf(project, id).x);
    expect([xs[1]! - xs[0]!, xs[2]! - xs[1]!]).toEqual([308, 308]);
    // The box hugs its height: the tallest child (the cross axis, as today).
    expect(rectOf(project, 'B').width).toBe(300);
    expect(rectOf(project, 'B').height).toBe(control());
  });

  it('raises no overflow warning on the main axis', () => {
    const { warnings } = laid(lib(carousel('fill')));
    expect(warnings.map((w) => w.text)).toEqual([]);
  });

  it('is stable: a second layout changes nothing', () => {
    const l = lib(carousel('fill'));
    const once = laid(l).project;
    expect(laid(l, once).project).toEqual(once);
  });

  it('an edit that gives the children other sizes still leaves them at the page width', () => {
    const l = lib(carousel('fill'));
    const p = laid(l).project;
    const edited = {
      ...p,
      markings: p.markings.map((m) =>
        m.id === 'S' ? { ...m, rect: { ...m.rect, width: 77 } } : m,
      ),
    };
    const next = layoutAfterOperation(p, edited, l.catalog, approximateMeasurer).project;
    expect(rectOf(next, 'S').width).toBe(300);
  });
});

describe('`itemSize` with a number', () => {
  it('each child gets it, the box (fixed width) is not overflowed', () => {
    const { project, warnings } = laid(lib(carousel(120)));
    expect(['LONG', 'S', 'SHORT'].map((id) => rectOf(project, id).width)).toEqual([
      120, 120, 120,
    ]);
    expect(warnings.map((w) => w.text)).toEqual([]);
  });
});

describe('`itemSize: "fill"` inside a `hug` slot', () => {
  it('has no extent to give: each child keeps its own size, with the warning', () => {
    const { project, warnings } = laid(lib(carousel('fill', 'hug')));
    expect(rectOf(project, 'S').width).toBe(50);
    expect(warnings.map((w) => w.text)).toContain(
      "Box: itemSize fill inside hug: using the child's size",
    );
  });
});

// CL1 (#5300, P1): the pages of a pager go past the slot on its main axis on purpose, so neither the drawing check
// (`component-overflow`) nor the "did not fit in the slot" check of the children flags them; a slot without
// `itemSize` still does.
describe('the overflow checks of a pager slot', () => {
  const kids = ['LONG', 'S', 'SHORT'].map((id) => ({
    id,
    slot: undefined,
    typeId: id === 'S' ? 'sized' : 'label',
  }));
  const outOf = (l: SizeLibrary): ReadonlySet<string> => {
    const { project } = laid(l);
    return childrenOutOfTheirSlot(project, l.catalog, 'B', approximateMeasurer, kids);
  };
  const overflow = (l: SizeLibrary): boolean => {
    const { project } = laid(l);
    return createDrawingCache()(project, l.catalog, approximateMeasurer, 0).get('B')!
      .overflow;
  };

  it('no child is out of its slot and the drawing does not overflow', () => {
    const l = lib(carousel('fill'));
    expect([...outOf(l)]).toEqual([]);
    expect(overflow(l)).toBe(false);
  });

  it('a number itemSize is the same', () => {
    const l = lib(carousel(250));
    expect([...outOf(l)]).toEqual([]);
    expect(overflow(l)).toBe(false);
  });

  it('a row slot without itemSize still flags the children that end outside it', () => {
    const l = lib(carousel(undefined, 100, { itemSize: undefined }), (c) => ({
      ...c,
      sizing: { width: 'hug', height: 'hug' },
    }));
    expect(outOf(l).size).toBeGreaterThan(0);
  });
});

// The pager axis of the drawing check comes from the layout resolved with the instance's values, not from the raw
// slot `layout`: a `type` or an `itemSize` given by an expression decides it as the layout does.
describe('the drawing overflow check of a pager slot reads the resolved layout', () => {
  const always = { $gte: [{ $field: 'padding' }, -1] };
  const overflow = (l: SizeLibrary): boolean => {
    const { project } = laid(l);
    return createDrawingCache()(project, l.catalog, approximateMeasurer, 0).get('B')!
      .overflow;
  };
  const hugLabel = (c: Json): Json => ({ ...c, sizing: { width: 'hug', height: 'hug' } });

  it('a `type` expression that resolves to a row is a pager: no overflow', () => {
    const l = lib(
      carousel('fill', 300, { type: { $if: always, then: 'row', else: 'column' } }),
    );
    expect(overflow(l)).toBe(false);
  });

  it('an `itemSize` expression that resolves to an invalid value is no pager: the overflow shows', () => {
    const plain = lib(carousel(undefined, 100, { itemSize: undefined }), hugLabel);
    expect(overflow(plain)).toBe(true);
    const invalid = lib(carousel({ $field: 'absent' }, 100), hugLabel);
    expect(overflow(invalid)).toBe(true);
  });
});
