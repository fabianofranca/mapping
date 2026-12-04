import { signal } from '@preact/signals';
import { afterEach, describe, expect, it } from 'vitest';
import { createInteractionState } from '../../../src/canvas/frame';
import { PointerInput } from '../../../src/canvas/input/pointer';
import { ViewportController } from '../../../src/canvas/viewportController';
import {
  addContainer,
  approximateMeasurer,
  createDrawingCache,
  projectIndex,
  type Marking,
  type MarkingVisibility,
  type Project,
  type Rect,
} from '../../../src/model';
import { selectItems } from '../../../src/store/ui';
import {
  addObservation,
  addStructured,
  structureBase,
  structureCatalog,
} from '../../support/structureLibrary';
import { componentSources, editorFor } from '../harness';

// The structural drop of a drag of one materialized marking (stage #3087, MS4, decision 12): the target lights up
// with the insertion line while dragging; the release stores the parent, the slot and the order, or leaves the
// marking loose, in one undo entry. A joint drag and an observation marking never change a stored parent.

const box = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** Panel `P` with a tile in each slot, a bare `Area`, and a loose tile `T` over empty space. All in `I1` at (0, 0). */
function scene(): Project {
  let p = addStructured(structureBase, 'P', 'panel', { rect: box(100, 100, 300, 100) });
  p = addStructured(p, 'L1', 'tile', {
    parentId: 'P',
    slot: 'left',
    rect: box(110, 110, 40, 40),
  });
  p = addStructured(p, 'R1', 'tile', {
    parentId: 'P',
    slot: 'right',
    rect: box(250, 110, 40, 40),
  });
  p = addObservation(p, 'Area', box(500, 100, 400, 300));
  p = addObservation(p, 'B', box(100, 600, 60, 30));
  return addStructured(p, 'T', 'tile', { rect: box(100, 500, 80, 40) });
}

/** `Strip` with four tiles laid out by it (R57.10): `S3` is cut at its right edge and `S4` lies past it. */
function stripScene(): Project {
  let p = addStructured(structureBase, 'Strip', 'strip', { rect: box(20, 230, 200, 60) });
  for (const [id, x] of [
    ['S1', 24],
    ['S2', 108],
    ['S3', 192],
    ['S4', 276],
  ] as const) {
    p = addStructured(p, id, 'tile', { parentId: 'Strip', rect: box(x, 240, 80, 40) });
  }
  return p;
}

function setup(
  project: Project = scene(),
  hidden: ReadonlyMap<string, MarkingVisibility> | null = null,
) {
  expect(project.containers[0]?.placement).toMatchObject({ x: 0, y: 0, scale: 1 });
  const base = editorFor(project, false, componentSources(structureCatalog));
  // A parent that cannot take a drop: the visibility map says it is hidden (the drop reads it, as it reads a layer).
  const editor = hidden
    ? { ...base, derived: { ...base.derived, markingVisibility: signal(hidden) } }
    : base;
  const container = document.createElement('div');
  document.body.append(container);
  const viewport = new ViewportController(container, () => editor.store.project.peek());
  const state = createInteractionState();
  const input = new PointerInput({
    container,
    ...editor,
    viewport,
    state,
    spaceDown: () => false,
  });
  const unbind = input.bind();
  const fire = (
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    x: number,
    y: number,
  ) =>
    container.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: x,
        clientY: y,
        bubbles: true,
      }),
    );
  const marking = (id: string): Marking =>
    projectIndex(editor.store.project.peek() as Project).markings.get(id) as Marking;
  const slotBox = (parent: string, slot: string): Rect =>
    createDrawingCache()(
      editor.store.project.peek() as Project,
      structureCatalog,
      approximateMeasurer,
      0,
    )
      .get(parent)!
      .slots.find((s) => s.id === slot)!.box;
  return {
    ...editor,
    state,
    fire,
    marking,
    slotBox,
    cleanup: () => {
      unbind();
      input.destroy();
      container.remove();
    },
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

/** Presses at `from`, moves to `to` in steps and releases; the callback sees the state before the release. */
function drag(
  s: ReturnType<typeof setup>,
  from: [number, number],
  to: [number, number],
  beforeRelease?: () => void,
) {
  s.fire('pointerdown', ...from);
  for (const t of [0.25, 0.5, 1]) {
    s.fire(
      'pointermove',
      from[0] + (to[0] - from[0]) * t,
      from[1] + (to[1] - from[1]) * t,
    );
  }
  beforeRelease?.();
  s.fire('pointerup', ...to);
}

describe('the structural drop of a single drag', () => {
  it('lights up the slot with the insertion line, and the release stores the parent, the slot and the order', () => {
    const s = setup();
    const right = s.slotBox('P', 'right');
    s.ui.selection.value = { kind: 'marking', id: 'T' };
    const to: [number, number] = [right.x + 2, right.y + right.height / 2];
    let during: ReturnType<typeof createInteractionState>['moveStructure']['value'] =
      null;
    drag(s, [140, 520], to, () => {
      during = s.state.moveStructure.value;
    });
    expect(during).toMatchObject({
      kind: 'slot',
      parentId: 'P',
      slot: 'right',
      insertAt: 0,
    });
    expect(s.state.moveStructure.value).toBeNull();
    expect(s.marking('T')).toMatchObject({ parentId: 'P', slot: 'right' });
    const ids = s.store.project.peek()!.markings.map((m) => m.id);
    expect(ids.indexOf('T')).toBeLessThan(ids.indexOf('R1'));
    // One undo entry puts everything back.
    expect(s.store.undo()).toBe(true);
    expect(s.marking('T')).toMatchObject({ parentId: null, rect: box(100, 500, 80, 40) });
    expect(s.marking('T').slot).toBeUndefined();
    s.cleanup();
  });

  it('releases a tile dragged out of its slot over empty space as loose', () => {
    const s = setup();
    s.ui.selection.value = { kind: 'marking', id: 'L1' };
    drag(s, [130, 130], [700, 650]);
    expect(s.marking('L1').parentId).toBeNull();
    expect(s.marking('L1').slot).toBeUndefined();
    expect(s.store.undo()).toBe(true);
    expect(s.marking('L1')).toMatchObject({ parentId: 'P', slot: 'left' });
    s.cleanup();
  });

  it('a tile dragged out of a panel inside an observation marking, over empty canvas below it, is loose and lights nothing (CL1 6.7)', () => {
    let p = addObservation(structureBase, 'Hold', box(10, 10, 380, 200));
    p = addStructured(p, 'Q', 'panel', {
      parentId: 'Hold',
      rect: box(30, 30, 300, 100),
    });
    p = addStructured(p, 'Q1', 'tile', {
      parentId: 'Q',
      slot: 'left',
      rect: box(40, 40, 40, 40),
    });
    const editor = editorFor(p, false, componentSources(structureCatalog), true);
    const container = document.createElement('div');
    document.body.append(container);
    const viewport = new ViewportController(container, () => editor.store.project.peek());
    const state = createInteractionState();
    const input = new PointerInput({
      container,
      ...editor,
      viewport,
      state,
      spaceDown: () => false,
    });
    const unbind = input.bind();
    const fire = (
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      x: number,
      y: number,
    ) =>
      container.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          clientX: x,
          clientY: y,
          bubbles: true,
        }),
      );
    editor.ui.selection.value = { kind: 'marking', id: 'Q1' };
    fire('pointerdown', 60, 60);
    const lit: unknown[] = [];
    for (let i = 1; i <= 12; i++) {
      fire('pointermove', 60 + (90 * i) / 12, 60 + (190 * i) / 12);
      lit.push(state.moveStructure.value);
    }
    fire('pointerup', 150, 250);
    const q1 = projectIndex(editor.store.project.peek() as Project).markings.get('Q1')!;
    expect(lit.at(-1)).toBeNull();
    expect(q1.parentId).toBeNull();
    expect(q1.slot).toBeUndefined();
    unbind();
    input.destroy();
    container.remove();
  });

  it('drops into an observation marking that holds it', () => {
    const s = setup();
    s.ui.selection.value = { kind: 'marking', id: 'T' };
    let during: ReturnType<typeof createInteractionState>['moveStructure']['value'] =
      null;
    drag(s, [140, 520], [640, 220], () => {
      during = s.state.moveStructure.value;
    });
    expect(during).toMatchObject({ kind: 'observation', parentId: 'Area' });
    expect(s.marking('T')).toMatchObject({ parentId: 'Area' });
    expect(s.marking('T').slot).toBeUndefined();
    s.cleanup();
  });

  it('a joint drag keeps every stored parent', () => {
    const s = setup();
    selectItems(s.ui, [
      { kind: 'marking', id: 'L1' },
      { kind: 'marking', id: 'R1' },
    ]);
    drag(s, [130, 130], [700, 650]);
    expect(s.marking('L1')).toMatchObject({ parentId: 'P', slot: 'left' });
    expect(s.marking('R1')).toMatchObject({ parentId: 'P', slot: 'right' });
    s.cleanup();
  });

  it('dragging an observation marking over a slot does not make it a child', () => {
    const s = setup();
    const left = s.slotBox('P', 'left');
    s.ui.selection.value = { kind: 'marking', id: 'B' };
    let during: ReturnType<typeof createInteractionState>['moveStructure']['value'] =
      null;
    drag(s, [130, 615], [left.x + 30, left.y + 20], () => {
      during = s.state.moveStructure.value;
    });
    expect(during).toBeNull();
    expect(s.marking('B').parentId).toBeNull();
    s.cleanup();
  });

  // #3248: a stored child keeps its parent unless it is dropped completely off it.
  describe('a stored child nudged by a few pixels keeps its parent and slot', () => {
    it('grabbed by the part that sticks out of its slot: the slot lights while dragging, and nothing is lost', () => {
      const s = setup(stripScene());
      expect(s.marking('S3')).toMatchObject({ parentId: 'Strip' });
      const before = s.marking('S3').rect;
      const stripRight = 20 + 200;
      expect(before.x + before.width).toBeGreaterThan(stripRight);
      expect(before.x).toBeLessThan(stripRight);
      s.ui.selection.value = { kind: 'marking', id: 'S3' };
      // Past the strip's right edge: outside every slot box, but still on the tile.
      const from: [number, number] = [stripRight + 12, before.y + before.height / 2];
      let during: ReturnType<typeof createInteractionState>['moveStructure']['value'] =
        null;
      drag(s, from, [from[0] + 6, from[1]], () => {
        during = s.state.moveStructure.value;
      });
      expect(during).toMatchObject({ kind: 'slot', parentId: 'Strip' });
      expect(s.state.moveStructure.value).toBeNull();
      expect(s.marking('S3')).toMatchObject({ parentId: 'Strip' });
      expect(s.marking('S3').rect.x).toBe(before.x);
      // At most one undo entry: the structure is the same after it.
      s.store.undo();
      expect(s.marking('S3')).toMatchObject({ parentId: 'Strip' });
      s.cleanup();
    });

    it('with its parent unable to take a drop, released over empty canvas: keeps the parent and slot, with no container snap', () => {
      const withSecond = addContainer(scene(), {
        id: 'I2',
        file: 'images/second.png',
        width: 500,
        height: 400,
      });
      const s = setup(withSecond, new Map<string, MarkingVisibility>([['P', 'hidden']]));
      const second = s.store.project.peek()!.containers.find((c) => c.id === 'I2')!;
      expect(second.placement.x).toBeGreaterThan(1000);
      s.ui.selection.value = { kind: 'marking', id: 'L1' };
      let during: ReturnType<typeof createInteractionState>['moveStructure']['value'] =
        null;
      let snapLit: string | null = 'unset';
      drag(s, [130, 130], [second.placement.x + 300, 330], () => {
        during = s.state.moveStructure.value;
        snapLit = s.state.moveTarget.value;
      });
      expect(during).toEqual({ kind: 'keep' });
      expect(snapLit).toBeNull();
      expect(s.marking('L1')).toMatchObject({ parentId: 'P', slot: 'left' });
      expect(s.marking('L1').containerId).toBe('I1');
      s.cleanup();
    });

    it('over a loose observation marking, the dragged child still goes into the marking that holds it, not keep', () => {
      const s = setup(scene(), new Map<string, MarkingVisibility>([['P', 'hidden']]));
      s.ui.selection.value = { kind: 'marking', id: 'L1' };
      drag(s, [130, 130], [640 - 10, 220 - 10 + 5]);
      expect(s.marking('L1')).toMatchObject({ parentId: 'Area' });
      s.cleanup();
    });
  });
});
