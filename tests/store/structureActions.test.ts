import { beforeEach, describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createDrawingCache,
  type Marking,
  type Project,
  type Rect,
} from '../../src/model';
import { createProjectStore, type ProjectStore } from '../../src/store/history';
import { createLayoutHook } from '../../src/store/layoutHook';
import { createProjectActions } from '../../src/store/project';
import {
  SPEC_ID,
  addObservation,
  addStructured,
  structureBase,
  structureCatalog,
} from '../support/structureLibrary';

// The gesture's structural drop and the Palette's parent and slot (stage #3087, MS4, decision 12): a drop into a
// slot, into an observation marking and onto empty space, each one undo entry; a joint drag and the arrow keys keep
// every stored parent; Add writes the parent and the slot.

const box = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/**
 * A panel `P` (two slots), two tiles in `left` (`L1`, `L2`) and one in `right` (`R1`), a bare area `Area`
 * and a loose tile `T` over empty space.
 */
function scene(): Project {
  let p = addStructured(structureBase, 'P', 'panel', { rect: box(100, 100, 300, 100) });
  p = addStructured(p, 'L1', 'tile', {
    parentId: 'P',
    slot: 'left',
    rect: box(110, 110, 40, 40),
  });
  p = addStructured(p, 'L2', 'tile', {
    parentId: 'P',
    slot: 'left',
    rect: box(160, 110, 40, 40),
  });
  p = addStructured(p, 'R1', 'tile', {
    parentId: 'P',
    slot: 'right',
    rect: box(250, 110, 40, 40),
  });
  p = addObservation(p, 'Area', box(500, 100, 400, 300));
  return addStructured(p, 'T', 'tile', { rect: box(100, 500, 80, 40) });
}

function setup(initial: Project = scene(), laysOut = false) {
  const layout = createLayoutHook({
    catalog: () => structureCatalog,
    measure: () => approximateMeasurer,
  });
  const store = createProjectStore({
    now: () => '2026-10-01T00:00:00.000Z',
    ...(laysOut ? { layout } : {}),
  });
  let n = 0;
  const actions = createProjectActions(store, {
    newId: () => `N${++n}`,
    components: () => structureCatalog,
    measure: () => approximateMeasurer,
  });
  store.load(initial);
  return { store, actions };
}

/** How many undo entries exist (undoes everything and redoes). */
function undoDepth(store: ProjectStore): number {
  let depth = 0;
  while (store.undo()) depth++;
  for (let i = 0; i < depth; i++) store.redo();
  return depth;
}

const current = (store: ProjectStore): Project => store.project.value as Project;
const get = (p: Project, id: string): Marking =>
  p.markings.find((m) => m.id === id) as Marking;
const order = (p: Project): string[] => p.markings.map((m) => m.id);

/** The release of a single drag: the preview, the final move with the target, one commit. */
function drop(
  { store, actions }: ReturnType<typeof setup>,
  id: string,
  dx: number,
  dy: number,
  parent?: Parameters<ReturnType<typeof setup>['actions']['finishMarkingMove']>[3],
) {
  expect(actions.beginGesture().ok).toBe(true);
  actions.previewMarkingMove(id, dx, dy);
  const result = actions.finishMarkingMove(id, dx, dy, parent);
  expect(result.ok).toBe(true);
  actions.commitGesture();
  return current(store);
}

// M2 of #5896 (R9.9): the app's store lays the tree out, so a nudge that stays in the own slot puts it back.
describe('finishMarkingMove of a nudge in the own slot', () => {
  it('changes nothing and makes no undo entry', () => {
    const ctx = setup(scene(), true);
    // A first operation lays the tree out, as in the app.
    ctx.actions.setMarkingParent('L2', { parentId: 'P', slot: 'left', index: 0 });
    const before = current(ctx.store);
    const depth = undoDepth(ctx.store);
    const at = order(before).filter((id) => id === 'L1' || id === 'L2');
    const after = drop(ctx, 'L1', 3, 2, {
      parentId: 'P',
      slot: 'left',
      index: at.indexOf('L1'),
    });
    expect(after.markings).toEqual(before.markings);
    expect(undoDepth(ctx.store)).toBe(depth);
  });
});

describe('finishMarkingMove with a structural target', () => {
  let ctx: ReturnType<typeof setup>;
  let depth: number;
  beforeEach(() => {
    ctx = setup();
    depth = undoDepth(ctx.store);
  });

  it('a drop into a slot stores the parent, the slot and the index, in one undo entry', () => {
    const after = drop(ctx, 'T', 200, -380, { parentId: 'P', slot: 'right', index: 0 });
    expect(get(after, 'T')).toMatchObject({ parentId: 'P', slot: 'right' });
    expect(order(after).indexOf('T')).toBeLessThan(order(after).indexOf('R1'));
    expect(undoDepth(ctx.store)).toBe(depth + 1);
    ctx.store.undo();
    const before = current(ctx.store);
    expect(get(before, 'T')).toMatchObject({
      parentId: null,
      rect: box(100, 500, 80, 40),
    });
    expect(get(before, 'T').slot).toBeUndefined();
  });

  it('a drop into an observation marking stores it as the parent and no slot', () => {
    const after = drop(ctx, 'L1', 500, 100, { parentId: 'Area' });
    expect(get(after, 'L1').parentId).toBe('Area');
    expect(get(after, 'L1').slot).toBeUndefined();
    expect(get(after, 'L1').rect).toMatchObject({ x: 610, y: 210 });
    expect(undoDepth(ctx.store)).toBe(depth + 1);
  });

  it('a drop onto empty space makes the marking loose and drops the slot', () => {
    const after = drop(ctx, 'L1', 0, 400, null);
    expect(get(after, 'L1').parentId).toBeNull();
    expect(get(after, 'L1').slot).toBeUndefined();
    expect(get(after, 'L1').rect).toMatchObject({ x: 110, y: 510 });
    expect(undoDepth(ctx.store)).toBe(depth + 1);
    ctx.store.undo();
    expect(get(current(ctx.store), 'L1')).toMatchObject({
      parentId: 'P',
      slot: 'left',
      rect: box(110, 110, 40, 40),
    });
  });

  it('a drop on the marking’s own slot only reorders', () => {
    const after = drop(ctx, 'L2', 0, 0, { parentId: 'P', slot: 'left', index: 0 });
    expect(get(after, 'L2')).toMatchObject({ parentId: 'P', slot: 'left' });
    expect(order(after).indexOf('L2')).toBeLessThan(order(after).indexOf('L1'));
    // Laid out in the slot of its parent (continuous layout, #3136): first of the slot, at its materialized size.
    expect(get(after, 'L2').rect).toEqual(box(110, 130, 80, 40));
    // The slot passes the space in order (decision 21 of #5491): the second child gets what the first leaves.
    expect(get(after, 'L1').rect).toEqual(box(194, 130, 46, 40));
    expect(undoDepth(ctx.store)).toBe(depth + 1);
  });

  it('without a target a materialized marking keeps its stored parent and slot', () => {
    const after = drop(ctx, 'L1', 5, 5);
    expect(get(after, 'L1')).toMatchObject({ parentId: 'P', slot: 'left' });
    // The nudge does not place it: the layout puts it back where its slot holds it (continuous layout, #3136).
    expect(get(after, 'L1').rect).toEqual(box(110, 130, 80, 40));
  });
});

describe('a joint drag and the arrow keys never change a stored parent', () => {
  it('keeps the parent and the slot of every item', () => {
    const { store, actions } = setup();
    const items = [
      { kind: 'marking', id: 'L1' },
      { kind: 'marking', id: 'R1' },
    ] as const;
    expect(actions.beginGesture().ok).toBe(true);
    actions.previewItemsMove(items, 600, 300);
    expect(actions.finishItemsMove(items, 600, 300).ok).toBe(true);
    actions.commitGesture();
    expect(get(current(store), 'L1')).toMatchObject({ parentId: 'P', slot: 'left' });
    expect(get(current(store), 'R1')).toMatchObject({ parentId: 'P', slot: 'right' });

    expect(actions.beginGesture().ok).toBe(true);
    actions.previewItemsNudge(items, 1, 1);
    expect(actions.finishItemsNudge(items, 1, 1).ok).toBe(true);
    actions.commitGesture();
    expect(get(current(store), 'L1')).toMatchObject({ parentId: 'P', slot: 'left' });
    expect(get(current(store), 'R1')).toMatchObject({ parentId: 'P', slot: 'right' });
  });
});

describe('the Palette writes the parent and the slot', () => {
  it('Add with a slot target stores both', () => {
    const { store, actions } = setup();
    const result = actions.addComponent({
      containerId: 'I1',
      parentId: 'P',
      slot: 'right',
      specId: SPEC_ID,
      typeId: 'tile',
    });
    expect(result.ok).toBe(true);
    const id = result.ok ? result.value.markingId : '';
    expect(get(current(store), id)).toMatchObject({ parentId: 'P', slot: 'right' });
  });

  it('Add with a component with a slot selected stores the slot the placement picks', () => {
    const { store, actions } = setup();
    const result = actions.addComponent({
      containerId: 'I1',
      parentId: 'P',
      specId: SPEC_ID,
      typeId: 'tile',
    });
    expect(result.ok).toBe(true);
    const id = result.ok ? result.value.markingId : '';
    expect(get(current(store), id)).toMatchObject({ parentId: 'P', slot: 'left' });
  });

  it('typing a bare marking drawn over a slot stores the slot with the parent', () => {
    let p = scene();
    const right = createDrawingCache()(p, structureCatalog, approximateMeasurer, 0)
      .get('P')!
      .slots.find((s) => s.id === 'right')!.box;
    // At the far corner of the slot, clear of the tile `R1` that sits at its start.
    p = addObservation(p, 'B', {
      x: right.x + right.width - 24,
      y: right.y + right.height - 24,
      width: 20,
      height: 20,
    });
    const { store, actions } = setup(p);
    const layer = current(store).layers.find((l) => l.name === 'Structure')!;
    const typed = actions.addTypedAnnotation('B', layer.id, {
      specId: SPEC_ID,
      typeId: 'tile',
    });
    expect(typed.ok).toBe(true);
    expect(get(current(store), 'B')).toMatchObject({ parentId: 'P', slot: 'right' });
    const annotation = current(store).annotations.find((a) => a.markingId === 'B')!;
    const removed = actions.removeAnnotation(annotation.id);
    expect(removed.ok).toBe(true);
    expect(get(current(store), 'B').slot).toBeUndefined();
  });
});

describe('the setMarkingParent action', () => {
  it('sets the parent of a materialized marking in one entry and refuses an observation one', () => {
    const { store, actions } = setup();
    const depth = undoDepth(store);
    expect(
      actions.setMarkingParent('T', { parentId: 'P', slot: 'left', index: 1 }).ok,
    ).toBe(true);
    expect(get(current(store), 'T')).toMatchObject({ parentId: 'P', slot: 'left' });
    expect(undoDepth(store)).toBe(depth + 1);
    const refused = actions.setMarkingParent('Area', { parentId: 'P', slot: 'left' });
    expect(refused).toMatchObject({ ok: false });
  });
});
