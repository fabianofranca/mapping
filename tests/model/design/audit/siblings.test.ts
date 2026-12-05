import { describe, expect, it } from 'vitest';
import { auditedMarkings, TOLERANCE } from '../../../../src/model/design/audit/scope';
import {
  siblingSets,
  type SiblingSet,
} from '../../../../src/model/design/audit/siblings';
import type {
  ComponentCatalog,
  SpecComponents,
} from '../../../../src/model/componentCatalog';
import type { TemplateNode } from '../../../../src/model/components/componentFormat';
import type { Rect } from '../../../../src/model/types';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../../../support/screenLibraries';
import { buildScreen, type Built, type InstanceSpec } from './support';

// The sibling sets of the design audit (stage #3587, decision 7): which markings are "the same group", how the
// group is arranged (column, row, grid, free), the gaps between its members and where the gaps came from.

const R = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** The ids, by library, of the types the tests use (the libraries' contract). */
const KINDS = {
  ui: { leaf: 'ui/button', holder: 'ui/column', slot: 'items', root: 'ui/screen' },
  blocks: {
    leaf: 'blocks/action',
    holder: 'blocks/stack',
    slot: 'parts',
    root: 'blocks/pane',
  },
} as const;
const kindsOf = (lib: ScreenLibrary) => KINDS[lib.id as keyof typeof KINDS];

/** Leaves at the container's top level (no parent), one per entry, in the order of the entries. */
function topLevel(
  lib: ScreenLibrary,
  rects: Readonly<Record<string, Rect>>,
  opts: { density?: number } = {},
): Built {
  const instances: InstanceSpec[] = Object.entries(rects).map(([key, rect]) => ({
    key,
    type: kindsOf(lib).leaf,
    rect,
  }));
  return buildScreen(lib, instances, opts);
}

/**
 * Leaves with rectangles in UNITS that may have decimals: the stored pixels are whole numbers, so the container
 * gets a density of 10 and each rectangle is given in tenths of a unit.
 */
function topLevelUnits(lib: ScreenLibrary, rects: Readonly<Record<string, Rect>>): Built {
  const scaled = Object.fromEntries(
    Object.entries(rects).map(([key, r]) => [
      key,
      R(
        Math.round(r.x * 10),
        Math.round(r.y * 10),
        Math.round(r.width * 10),
        Math.round(r.height * 10),
      ),
    ]),
  );
  return topLevel(lib, scaled, { density: 10 });
}

/** The sets of a built screen, the way the audit asks for them. */
function setsOf(built: Built, withCatalog = true): readonly SiblingSet[] {
  const subjects = auditedMarkings(built.project, built.containerId, built.drawings);
  return siblingSets(
    built.project,
    built.containerId,
    subjects,
    built.drawings,
    withCatalog ? built.catalog : undefined,
  );
}

/** The only set of a screen. */
function onlySet(built: Built): SiblingSet {
  const sets = setsOf(built);
  expect(sets).toHaveLength(1);
  return sets[0]!;
}

/** A screen with a holder (its slot lays out the children) and leaves inside it. */
function inHolder(
  lib: ScreenLibrary,
  rects: Readonly<Record<string, Rect>>,
  opts: { density?: number } = {},
): Built {
  const k = kindsOf(lib);
  const holder = R(0, 0, 400, 600);
  const instances: InstanceSpec[] = [
    { key: 'holder', type: k.holder, rect: holder },
    ...Object.entries(rects).map(([key, rect]) => ({
      key,
      type: k.leaf,
      parent: 'holder',
      slot: k.slot,
      rect,
    })),
  ];
  return buildScreen(lib, instances, opts);
}

describe('siblingSets', () => {
  describe.each(SCREEN_LIBRARIES)('with the library $id', (lib) => {
    it('gives no set for a group of one member', () => {
      expect(setsOf(topLevel(lib, { a: R(10, 10, 100, 40) }))).toEqual([]);
    });

    it('gives no set for an empty list of subjects', () => {
      const built = topLevel(lib, { a: R(10, 10, 100, 40), b: R(10, 60, 100, 40) });
      expect(
        siblingSets(built.project, built.containerId, [], built.drawings, built.catalog),
      ).toEqual([]);
    });

    describe('a column', () => {
      const built = topLevel(lib, {
        a: R(10, 10, 100, 40),
        b: R(10, 58, 100, 40),
        c: R(10, 110, 100, 30),
      });
      const set = onlySet(built);

      it('is a column of the three members in drawing order, with their boxes in units', () => {
        expect(set.arrangement).toBe('column');
        expect(set.parentId).toBeNull();
        expect(set.slot).toBeNull();
        expect(set.members.map((m) => m.id)).toEqual([
          built.ids.a,
          built.ids.b,
          built.ids.c,
        ]);
        expect([...set.boxes.keys()]).toEqual([built.ids.a, built.ids.b, built.ids.c]);
        expect(set.boxes.get(built.ids.c!)).toEqual(R(10, 110, 100, 30));
        expect(set.bands).toBeUndefined();
      });

      it('has a vertical gap between each member and the previous one', () => {
        expect(set.gaps).toEqual([
          { axis: 'vertical', value: 8, between: [built.ids.a, built.ids.b] },
          { axis: 'vertical', value: 12, between: [built.ids.b, built.ids.c] },
        ]);
      });

      it('sorts by top, whatever the drawing order is', () => {
        const shuffled = topLevel(lib, {
          c: R(10, 110, 100, 30),
          a: R(10, 10, 100, 40),
          b: R(10, 58, 100, 40),
        });
        const result = onlySet(shuffled);
        expect(result.arrangement).toBe('column');
        expect(result.members.map((m) => m.id)).toEqual([
          shuffled.ids.c,
          shuffled.ids.a,
          shuffled.ids.b,
        ]);
        expect(result.gaps.map((g) => [g.between, g.value])).toEqual([
          [[shuffled.ids.a, shuffled.ids.b], 8],
          [[shuffled.ids.b, shuffled.ids.c], 12],
        ]);
      });
    });

    describe('a row', () => {
      const built = topLevel(lib, {
        a: R(10, 10, 100, 40),
        b: R(120, 10, 80, 40),
        c: R(216, 20, 60, 30),
      });
      const set = onlySet(built);

      it('is a row with horizontal gaps from left to right', () => {
        expect(set.arrangement).toBe('row');
        expect(set.gaps).toEqual([
          { axis: 'horizontal', value: 10, between: [built.ids.a, built.ids.b] },
          { axis: 'horizontal', value: 16, between: [built.ids.b, built.ids.c] },
        ]);
      });
    });

    describe('two members', () => {
      it('one above the other is a column with one gap', () => {
        const built = topLevel(lib, { a: R(10, 10, 100, 40), b: R(10, 60, 100, 40) });
        const set = onlySet(built);
        expect(set.arrangement).toBe('column');
        expect(set.gaps).toEqual([
          { axis: 'vertical', value: 10, between: [built.ids.a, built.ids.b] },
        ]);
      });

      it('side by side at the same top is a row with one gap', () => {
        const built = topLevel(lib, { a: R(10, 10, 100, 40), b: R(120, 10, 100, 40) });
        const set = onlySet(built);
        expect(set.arrangement).toBe('row');
        expect(set.gaps).toEqual([
          { axis: 'horizontal', value: 10, between: [built.ids.a, built.ids.b] },
        ]);
      });

      it('in a diagonal (column and row at once) is free, with no gaps', () => {
        const set = onlySet(
          topLevel(lib, { a: R(10, 10, 50, 50), b: R(70, 70, 50, 50) }),
        );
        expect(set.arrangement).toBe('free');
        expect(set.gaps).toEqual([]);
        expect(set.bands).toBeUndefined();
      });
    });

    describe('a grid', () => {
      const built = topLevel(lib, {
        // The first band: tops 10 and 14, bottoms 50 and 60.
        a: R(10, 10, 100, 40),
        b: R(130, 14, 100, 46),
        // The second band: tops 80 and 76, bottoms 120 and 110.
        c: R(130, 76, 100, 34),
        d: R(10, 80, 100, 40),
      });
      const set = onlySet(built);

      it('is a grid whose bands go top to bottom, each one from left to right', () => {
        expect(set.arrangement).toBe('grid');
        expect(set.bands).toEqual([
          [built.ids.a, built.ids.b],
          [built.ids.d, built.ids.c],
        ]);
      });

      it('has the gaps inside each band and the one between the bands', () => {
        expect(set.gaps).toEqual([
          { axis: 'horizontal', value: 20, between: [built.ids.a, built.ids.b], band: 0 },
          { axis: 'horizontal', value: 20, between: [built.ids.d, built.ids.c], band: 1 },
          {
            axis: 'vertical',
            value: 16,
            // The largest bottom of the upper band (b, 60) and the smallest top of the lower one (c, 76).
            between: [built.ids.b, built.ids.c],
            band: 0,
            betweenBands: true,
          },
        ]);
      });

      it('keeps the drawing order of the members', () => {
        expect(set.members.map((m) => m.id)).toEqual([
          built.ids.a,
          built.ids.b,
          built.ids.c,
          built.ids.d,
        ]);
      });

      it('is free when a band is not a row', () => {
        const broken = topLevel(lib, {
          a: R(10, 10, 100, 40),
          b: R(60, 14, 100, 40),
          c: R(10, 100, 100, 40),
          d: R(130, 100, 100, 40),
        });
        const result = onlySet(broken);
        expect(result.arrangement).toBe('free');
        expect(result.gaps).toEqual([]);
        expect(result.bands).toBeUndefined();
      });
    });

    describe('a free set', () => {
      it('is free for a single band that is not a row (members overlap sideways)', () => {
        const set = onlySet(
          topLevel(lib, { a: R(10, 10, 100, 100), b: R(60, 60, 100, 100) }),
        );
        expect(set.arrangement).toBe('free');
        expect(set.gaps).toEqual([]);
      });

      it('is free for an L shape', () => {
        const set = onlySet(
          topLevel(lib, {
            a: R(10, 10, 40, 100),
            b: R(10, 20, 100, 40),
          }),
        );
        expect(set.arrangement).toBe('free');
        expect(set.gaps).toEqual([]);
      });

      it('is free when members overlap beyond the tolerance (no column, no row)', () => {
        const set = onlySet(
          topLevelUnits(lib, { a: R(10, 10, 50, 20), b: R(10, 29.4, 50, 20) }),
        );
        expect(set.arrangement).toBe('free');
      });
    });

    describe('the tolerance', () => {
      const column = (gap: number): SiblingSet =>
        onlySet(topLevelUnits(lib, { a: R(0, 0, 50, 20), b: R(0, 20 + gap, 50, 20) }));

      it('makes a gap of 0.4 exactly 0', () => {
        const set = column(0.4);
        expect(set.arrangement).toBe('column');
        expect(set.gaps[0]!.value).toBe(0);
        expect(Object.is(set.gaps[0]!.value, 0)).toBe(true);
      });

      it('makes a gap of exactly the tolerance 0', () => {
        expect(column(TOLERANCE).gaps[0]!.value).toBe(0);
      });

      it('keeps a gap of 0.6 as it is, unrounded', () => {
        expect(column(0.6).gaps[0]!.value).toBeCloseTo(0.6, 10);
      });

      it('makes an overlap of 0.4 a gap of exactly 0 and still a column', () => {
        const set = column(-0.4);
        expect(set.arrangement).toBe('column');
        expect(Object.is(set.gaps[0]!.value, 0)).toBe(true);
      });

      it('does not round a gap to one decimal', () => {
        // 11 pixels at density 8 are 1.375 units.
        const built = topLevel(
          lib,
          { a: R(0, 0, 400, 160), b: R(0, 171, 400, 160) },
          { density: 8 },
        );
        expect(onlySet(built).gaps[0]!.value).toBe(1.375);
      });

      it('makes a touching row exactly 0 as well', () => {
        const set = onlySet(
          topLevelUnits(lib, { a: R(0, 0, 50, 20), b: R(50.3, 0, 50, 20) }),
        );
        expect(set.arrangement).toBe('row');
        expect(set.gaps[0]!.value).toBe(0);
      });

      it('joins a band for a vertical overlap above the tolerance and splits it at the tolerance', () => {
        const rows = (overlap: number) =>
          onlySet(
            topLevelUnits(lib, {
              a: R(0, 0, 50, 20),
              b: R(60, 0, 50, 20),
              c: R(0, 20 - overlap, 50, 20),
              d: R(60, 20 - overlap, 50, 20),
            }),
          );
        // An overlap of 0.5 starts a new band: a grid with a gap of 0 between the bands.
        const split = rows(0.5);
        expect(split.arrangement).toBe('grid');
        expect(split.gaps.at(-1)).toMatchObject({ betweenBands: true, value: 0 });
        // An overlap of 0.6 joins the band, which is then not a row: free.
        expect(rows(0.6).arrangement).toBe('free');
      });
    });

    describe('the density', () => {
      it('gives the gaps and the boxes in units', () => {
        const built = topLevel(
          lib,
          { a: R(20, 20, 200, 80), b: R(20, 116, 200, 80) },
          { density: 2 },
        );
        const set = onlySet(built);
        expect(set.arrangement).toBe('column');
        expect(set.gaps).toEqual([
          { axis: 'vertical', value: 8, between: [built.ids.a, built.ids.b] },
        ]);
        expect(set.boxes.get(built.ids.b!)).toEqual(R(10, 58, 100, 40));
      });

      it('applies the tolerance in units', () => {
        // 0.4 of a unit at density 2 is 0.8 of a pixel: not storable, so use 1 pixel (0.5 unit) and 3 (1.5).
        const touching = topLevel(
          lib,
          { a: R(0, 0, 200, 80), b: R(0, 81, 200, 80) },
          { density: 2 },
        );
        expect(onlySet(touching).gaps[0]!.value).toBe(0);
        const apart = topLevel(
          lib,
          { a: R(0, 0, 200, 80), b: R(0, 83, 200, 80) },
          { density: 2 },
        );
        expect(onlySet(apart).gaps[0]!.value).toBeCloseTo(1.5, 10);
      });
    });

    describe('the groups', () => {
      it('puts two parents in two sets', () => {
        const k = kindsOf(lib);
        const built = buildScreen(lib, [
          { key: 'h1', type: k.holder, rect: R(0, 0, 300, 400) },
          { key: 'a', type: k.leaf, parent: 'h1', slot: k.slot, rect: R(0, 0, 100, 40) },
          { key: 'b', type: k.leaf, parent: 'h1', slot: k.slot, rect: R(0, 50, 100, 40) },
          { key: 'h2', type: k.holder, rect: R(400, 0, 300, 400) },
          {
            key: 'c',
            type: k.leaf,
            parent: 'h2',
            slot: k.slot,
            rect: R(400, 0, 100, 40),
          },
          {
            key: 'd',
            type: k.leaf,
            parent: 'h2',
            slot: k.slot,
            rect: R(400, 70, 100, 40),
          },
        ]);
        const sets = setsOf(built);
        const inner = sets.filter((s) => s.parentId !== null);
        expect(inner.map((s) => s.parentId)).toEqual([built.ids.h1, built.ids.h2]);
        expect(inner.map((s) => s.members.map((m) => m.id))).toEqual([
          [built.ids.a, built.ids.b],
          [built.ids.c, built.ids.d],
        ]);
        expect(inner.map((s) => s.gaps[0]!.value)).toEqual([10, 30]);
        // The two holders are siblings at the top level (a column-less pair, side by side: a row).
        const top = sets.filter((s) => s.parentId === null);
        expect(top).toHaveLength(1);
        expect(top[0]!.members.map((m) => m.id)).toEqual([built.ids.h1, built.ids.h2]);
      });

      it('keeps the parent and the slot of an inner set', () => {
        const built = inHolder(lib, { a: R(0, 0, 100, 40), b: R(0, 50, 100, 40) });
        // The holder alone at the top level makes no set.
        const set = onlySet(built);
        expect(set.parentId).toBe(built.ids.holder);
        expect(set.slot).toBe(kindsOf(lib).slot);
      });

      it('groups a subject by the parentId even when the parent is not a subject', () => {
        // The holder is left out of the subjects; its children still group by its id.
        const k = kindsOf(lib);
        const built = buildScreen(lib, [
          { key: 'h', type: k.holder, rect: R(0, 0, 300, 400) },
          { key: 'a', type: k.leaf, parent: 'h', slot: k.slot, rect: R(0, 0, 100, 40) },
          { key: 'b', type: k.leaf, parent: 'h', slot: k.slot, rect: R(0, 50, 100, 40) },
        ]);
        const subjects = auditedMarkings(built.project, 'I1', built.drawings).filter(
          (m) => m.id !== built.ids.h,
        );
        const sets = siblingSets(
          built.project,
          'I1',
          subjects,
          built.drawings,
          built.catalog,
        );
        expect(sets).toHaveLength(1);
        expect(sets[0]!.parentId).toBe(built.ids.h);
      });
    });

    describe('the origin', () => {
      it('is slot for the children of a slot that lays them out', () => {
        const set = onlySet(inHolder(lib, { a: R(0, 0, 100, 40), b: R(0, 50, 100, 40) }));
        expect(set.origin).toBe('slot');
      });

      it('is placed for the markings of the container itself', () => {
        const set = onlySet(topLevel(lib, { a: R(0, 0, 100, 40), b: R(0, 50, 100, 40) }));
        expect(set.origin).toBe('placed');
      });

      it('is placed without a catalog', () => {
        const built = inHolder(lib, { a: R(0, 0, 100, 40), b: R(0, 50, 100, 40) });
        const sets = setsOf(built, false);
        expect(sets).toHaveLength(1);
        expect(sets[0]!.origin).toBe('placed');
      });

      it('is placed when the slot has a layout of type none', () => {
        const built = inHolder(lib, { a: R(0, 0, 100, 40), b: R(0, 50, 100, 40) });
        const set = siblingSets(
          built.project,
          'I1',
          auditedMarkings(built.project, 'I1', built.drawings),
          built.drawings,
          withoutSlotLayouts(built.catalog),
        ).find((s) => s.parentId !== null)!;
        expect(set.origin).toBe('placed');
      });

      it('is placed when the slot has no layout at all', () => {
        const built = inHolder(lib, { a: R(0, 0, 100, 40), b: R(0, 50, 100, 40) });
        const set = siblingSets(
          built.project,
          'I1',
          auditedMarkings(built.project, 'I1', built.drawings),
          built.drawings,
          withoutSlotLayouts(built.catalog, true),
        ).find((s) => s.parentId !== null)!;
        expect(set.origin).toBe('placed');
      });
    });
  });

  describe('the slots of one parent (library ui)', () => {
    const lib = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;

    it('does not mix two slots of the same parent', () => {
      const built = buildScreen(lib, [
        { key: 'root', type: 'ui/screen', rect: R(0, 0, 1280, 800) },
        {
          key: 'a',
          type: 'ui/button',
          parent: 'root',
          slot: 'content',
          rect: R(16, 100, 200, 40),
        },
        {
          key: 'b',
          type: 'ui/button',
          parent: 'root',
          slot: 'content',
          rect: R(16, 150, 200, 40),
        },
        {
          key: 'c',
          type: 'ui/button',
          parent: 'root',
          slot: 'bottom',
          rect: R(16, 700, 200, 40),
        },
        {
          key: 'd',
          type: 'ui/button',
          parent: 'root',
          slot: 'bottom',
          rect: R(16, 750, 200, 40),
        },
      ]);
      const slotOf = built.drawings.get(built.ids.root!)!.slotOf;
      const inner = setsOf(built).filter((s) => s.parentId === built.ids.root);
      expect(inner).toHaveLength(2);
      for (const set of inner) {
        expect(set.slot).not.toBeNull();
        for (const m of set.members) expect(slotOf.get(m.id)).toBe(set.slot);
        expect(set.origin).toBe('slot');
      }
      expect(new Set(inner.map((s) => s.slot)).size).toBe(2);
      expect(inner.map((s) => s.members.length)).toEqual([2, 2]);
    });
  });
});

/**
 * The catalog with every slot layout turned into `{ type: 'none' }` (or removed): the library no longer lays the
 * children out.
 */
function withoutSlotLayouts(catalog: ComponentCatalog, remove = false): ComponentCatalog {
  const strip = (node: TemplateNode): TemplateNode => {
    if (node.type === 'slot') {
      const { layout, ...rest } = node;
      void layout;
      return remove ? rest : { ...rest, layout: { type: 'none' } };
    }
    if (node.type !== 'frame' || node.children === undefined) return node;
    return { ...node, children: node.children.map(strip) };
  };
  const out = new Map<string, SpecComponents>();
  for (const [specId, components] of catalog) {
    const byType = new Map(
      [...components.byType].map(([typeId, file]) => [
        typeId,
        { ...file, template: strip(file.template) },
      ]),
    );
    out.set(specId, { ...components, byType: byType as SpecComponents['byType'] });
  }
  return out;
}
