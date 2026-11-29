import { describe, expect, it } from 'vitest';
import {
  dropObservationsOf,
  dropSlotsOf,
  structuralDropTarget,
  type DropObservation,
  type DropSlot,
  type StructuralDropInput,
} from '../../src/canvas/structuralDrop';
import {
  approximateMeasurer,
  createDrawingCache,
  type MarkingVisibility,
  type Project,
  type Rect,
} from '../../src/model';
import {
  addObservation,
  addStructured,
  structureBase,
  structureCatalog,
} from '../support/structureLibrary';
import type { SlotFlow } from '../../src/model/slotFlow';

// The drop target of a dragged materialized marking (stage #3087, MS4, decision 12): the innermost slot box under the
// pointer, else the innermost observation marking that contains the dropped rectangle within the tolerance, else
// none; and the insertion index along the slot's main axis.

const ROW: SlotFlow = {
  type: 'row',
  reverse: false,
  rtl: false,
  orientation: 'vertical',
};
const COLUMN: SlotFlow = { ...ROW, type: 'column' };
const GRID: SlotFlow = { ...ROW, type: 'grid' };
const NONE: SlotFlow = { ...ROW, type: 'none' };

const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** Three 20 × 20 children side by side (x 0, 30, 60) inside a slot box of 100 × 40. */
function strip(flow: SlotFlow, over: Partial<DropSlot> = {}): DropSlot {
  return {
    parentId: 'P',
    slot: 'left',
    box: r(0, 0, 100, 40),
    flow,
    depth: 1,
    children: [
      { id: 'a', rect: r(0, 10, 20, 20) },
      { id: 'b', rect: r(30, 10, 20, 20) },
      { id: 'c', rect: r(60, 10, 20, 20) },
    ],
    ...over,
  };
}

/** Three 20 × 20 children stacked (y 0, 30, 60) inside a slot box of 40 × 100. */
function stack(flow: SlotFlow): DropSlot {
  return {
    parentId: 'P',
    slot: 'left',
    box: r(0, 0, 40, 100),
    flow,
    depth: 1,
    children: [
      { id: 'a', rect: r(10, 0, 20, 20) },
      { id: 'b', rect: r(10, 30, 20, 20) },
      { id: 'c', rect: r(10, 60, 20, 20) },
    ],
  };
}

function input(over: Partial<StructuralDropInput>): StructuralDropInput {
  return {
    slots: [],
    observations: [],
    excluded: new Set(['dragged']),
    draggedId: 'dragged',
    point: { x: 5, y: 5 },
    dropped: r(0, 0, 10, 10),
    tolerance: 12,
    ...over,
  };
}

const indexAt = (slot: DropSlot, x: number, y: number): number | undefined => {
  const target = structuralDropTarget(input({ slots: [slot], point: { x, y } }));
  return target?.kind === 'slot' ? target.insertAt : undefined;
};

describe('structuralDropTarget: which target', () => {
  it('takes the innermost slot under the pointer', () => {
    const outer = strip(ROW, { parentId: 'OUT', slot: 'outer', depth: 1 });
    const inner = strip(ROW, {
      parentId: 'IN',
      slot: 'inner',
      depth: 2,
      box: r(10, 5, 60, 30),
      children: [],
    });
    const target = structuralDropTarget(
      input({ slots: [outer, inner], point: { x: 40, y: 20 } }),
    );
    expect(target).toMatchObject({ kind: 'slot', parentId: 'IN', slot: 'inner' });
  });

  it('prefers a slot under the pointer to an observation marking that holds the rectangle', () => {
    const observation: DropObservation = { id: 'O', rect: r(-50, -50, 300, 300) };
    const target = structuralDropTarget(
      input({
        slots: [strip(ROW)],
        observations: [observation],
        point: { x: 40, y: 20 },
      }),
    );
    expect(target).toMatchObject({ kind: 'slot', parentId: 'P' });
  });

  it('never targets the dragged marking or its descendants', () => {
    const own = strip(ROW, { parentId: 'dragged', slot: 'own' });
    const below = strip(ROW, { parentId: 'child', slot: 'below', depth: 3 });
    const outer = strip(ROW, { parentId: 'OUT', slot: 'outer', depth: 1 });
    const target = structuralDropTarget(
      input({
        slots: [outer, own, below],
        excluded: new Set(['dragged', 'child']),
        point: { x: 40, y: 20 },
      }),
    );
    expect(target).toMatchObject({ kind: 'slot', parentId: 'OUT' });
    const none = structuralDropTarget(
      input({
        slots: [own, below],
        excluded: new Set(['dragged', 'child']),
        point: { x: 40, y: 20 },
      }),
    );
    expect(none).toBeNull();
    const observation: DropObservation = { id: 'dragged', rect: r(0, 0, 100, 100) };
    expect(
      structuralDropTarget(
        input({ observations: [observation], dropped: r(10, 10, 5, 5) }),
      ),
    ).toBeNull();
  });

  it('takes the innermost observation marking that holds the dropped rectangle', () => {
    const big: DropObservation = { id: 'BIG', rect: r(0, 0, 200, 200) };
    const small: DropObservation = { id: 'SMALL', rect: r(10, 10, 60, 60) };
    const target = structuralDropTarget(
      input({
        observations: [big, small],
        point: { x: 500, y: 500 },
        dropped: r(20, 20, 30, 30),
      }),
    );
    expect(target).toEqual({ kind: 'observation', parentId: 'SMALL', rect: small.rect });
  });

  it('holds the rectangle within the snap tolerance', () => {
    const area: DropObservation = { id: 'O', rect: r(0, 0, 100, 100) };
    const near = structuralDropTarget(
      input({
        observations: [area],
        point: { x: 500, y: 500 },
        dropped: r(80, 80, 30, 30),
      }),
    );
    expect(near).toMatchObject({ kind: 'observation', parentId: 'O' });
    const far = structuralDropTarget(
      input({
        observations: [area],
        point: { x: 500, y: 500 },
        dropped: r(80, 80, 50, 50),
      }),
    );
    expect(far).toBeNull();
  });

  it('has no target over empty space', () => {
    expect(structuralDropTarget(input({}))).toBeNull();
    expect(
      structuralDropTarget(input({ slots: [strip(ROW)], point: { x: 300, y: 300 } })),
    ).toBeNull();
  });
});

describe('structuralDropTarget: the insertion index', () => {
  it('follows x in a row', () => {
    const slot = strip(ROW);
    expect(indexAt(slot, 2, 20)).toBe(0);
    expect(indexAt(slot, 45, 20)).toBe(2);
    expect(indexAt(slot, 95, 20)).toBe(3);
  });

  it('follows y in a column', () => {
    const slot = stack(COLUMN);
    expect(indexAt(slot, 20, 2)).toBe(0);
    expect(indexAt(slot, 20, 45)).toBe(2);
    expect(indexAt(slot, 20, 95)).toBe(3);
  });

  it('inverts with reverse in a row and in a column', () => {
    expect(indexAt(strip({ ...ROW, reverse: true }), 95, 20)).toBe(0);
    expect(indexAt(strip({ ...ROW, reverse: true }), 2, 20)).toBe(3);
    expect(indexAt(stack({ ...COLUMN, reverse: true }), 20, 95)).toBe(0);
  });

  it('inverts with rtl in a row, composes with reverse and ignores it in a column', () => {
    expect(indexAt(strip({ ...ROW, rtl: true }), 95, 20)).toBe(0);
    expect(indexAt(strip({ ...ROW, rtl: true }), 2, 20)).toBe(3);
    expect(indexAt(strip({ ...ROW, rtl: true, reverse: true }), 2, 20)).toBe(0);
    expect(indexAt(stack({ ...COLUMN, rtl: true }), 20, 2)).toBe(0);
  });

  it('follows the reading order in a grid, with reverse and rtl', () => {
    const grid = (flow: SlotFlow): DropSlot => ({
      parentId: 'P',
      slot: 'g',
      box: r(0, 0, 100, 100),
      flow,
      depth: 1,
      children: [
        { id: 'a', rect: r(0, 0, 40, 40) },
        { id: 'b', rect: r(50, 0, 40, 40) },
        { id: 'c', rect: r(0, 50, 40, 40) },
        { id: 'd', rect: r(50, 50, 40, 40) },
      ],
    });
    expect(indexAt(grid(GRID), 2, 2)).toBe(0);
    expect(indexAt(grid(GRID), 70, 20)).toBe(1);
    expect(indexAt(grid(GRID), 20, 70)).toBe(2);
    expect(indexAt(grid(GRID), 95, 95)).toBe(4);
    expect(indexAt(grid({ ...GRID, rtl: true }), 70, 20)).toBe(0);
    expect(indexAt(grid({ ...GRID, rtl: true }), 20, 20)).toBe(1);
    expect(indexAt(grid({ ...GRID, reverse: true }), 95, 95)).toBe(0);
    expect(indexAt(grid({ ...GRID, reverse: true }), 2, 2)).toBe(4);
  });

  it('inserts last in a none slot', () => {
    expect(indexAt(strip(NONE), 2, 20)).toBe(3);
    expect(indexAt(strip(NONE), 45, 20)).toBe(3);
  });

  it('does not count the dragged marking', () => {
    const slot = strip(ROW);
    const target = structuralDropTarget(
      input({
        slots: [slot],
        draggedId: 'b',
        excluded: new Set(['b']),
        point: { x: 45, y: 20 },
      }),
    );
    // Among a and c (b is the dragged one): the point is past a and before c.
    expect(target).toMatchObject({ kind: 'slot', insertAt: 1 });
  });

  it('draws the insertion line between the neighbors, across the slot', () => {
    const slot = strip(ROW);
    const between = structuralDropTarget(
      input({ slots: [slot], point: { x: 45, y: 20 } }),
    );
    expect(between).toMatchObject({
      kind: 'slot',
      insertAt: 2,
      line: { x1: 55, y1: 10, x2: 55, y2: 30 },
    });
    const first = structuralDropTarget(input({ slots: [slot], point: { x: 2, y: 20 } }));
    expect(first).toMatchObject({ line: { x1: 0, x2: 0 } });
    const last = structuralDropTarget(input({ slots: [slot], point: { x: 95, y: 20 } }));
    expect(last).toMatchObject({ line: { x1: 80, x2: 80 } });
  });

  it('draws a horizontal line in a column and none in a none slot', () => {
    const column = structuralDropTarget(
      input({ slots: [stack(COLUMN)], point: { x: 20, y: 45 } }),
    );
    expect(column).toMatchObject({
      insertAt: 2,
      line: { y1: 55, y2: 55, x1: 10, x2: 30 },
    });
    const none = structuralDropTarget(
      input({ slots: [strip(NONE)], point: { x: 20, y: 20 } }),
    );
    expect(none).toMatchObject({ kind: 'slot', insertAt: 3, line: null });
  });

  it('puts the line at the start edge of an empty slot, mirrored in rtl', () => {
    const empty = strip(ROW, { children: [] });
    expect(
      structuralDropTarget(input({ slots: [empty], point: { x: 40, y: 20 } })),
    ).toMatchObject({ insertAt: 0, line: { x1: 0, y1: 0, x2: 0, y2: 40 } });
    const mirrored = strip({ ...ROW, rtl: true }, { children: [] });
    expect(
      structuralDropTarget(input({ slots: [mirrored], point: { x: 40, y: 20 } })),
    ).toMatchObject({ insertAt: 0, line: { x1: 100, x2: 100 } });
  });
});

// What the slots and the observation markings offer to a drop: only what `setMarkingParent` accepts and what shows.
describe('the drop candidates of a project', () => {
  const withPanel = (over: Record<string, unknown> = {}): Project => {
    const p = addStructured(structureBase, 'P', 'panel', {
      rect: { x: 100, y: 100, width: 300, height: 100 },
    });
    return {
      ...p,
      markings: p.markings.map((m) => (m.id === 'P' ? { ...m, ...over } : m)),
    };
  };
  const slotsOf = (
    p: Project,
    options?: Parameters<typeof dropSlotsOf>[3],
  ): readonly DropSlot[] =>
    dropSlotsOf(
      p,
      structureCatalog,
      createDrawingCache()(p, structureCatalog, approximateMeasurer, 0),
      options,
    );
  const hidden = new Map<string, MarkingVisibility>([['P', 'hidden']]);

  it('offers the slots of a solid, visible marking', () => {
    expect(slotsOf(withPanel()).map((s) => s.slot)).toEqual(['left', 'right']);
  });

  it('offers no slot of a floating or decorative marking: it cannot be a parent', () => {
    expect(slotsOf(withPanel({ floating: true }))).toEqual([]);
    expect(slotsOf(withPanel({ decorative: true }))).toEqual([]);
  });

  it('offers no slot of a hidden marking', () => {
    expect(slotsOf(withPanel(), { visibility: hidden })).toEqual([]);
  });

  it('with `only`, offers the slots of that marking alone', () => {
    const p = addStructured(withPanel(), 'Q', 'panel', {
      rect: { x: 500, y: 100, width: 300, height: 100 },
    });
    expect(new Set(slotsOf(p).map((s) => s.parentId))).toEqual(new Set(['P', 'Q']));
    expect(new Set(slotsOf(p, { only: 'Q' }).map((s) => s.parentId))).toEqual(
      new Set(['Q']),
    );
  });

  it('offers no observation marking that is hidden', () => {
    const p = addObservation(structureBase, 'O', { x: 0, y: 0, width: 50, height: 50 });
    expect(dropObservationsOf(p, new Set()).map((o) => o.id)).toEqual(['O']);
    expect(dropObservationsOf(p, new Set(), new Map([['O', 'hidden']]))).toEqual([]);
  });
});
