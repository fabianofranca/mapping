// Long press with a finger (T2, decisions 2, 12 and 13 of #4733): the rectangle, the menu and the ring.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInteractionState } from '../../../src/canvas/frame';
import { PointerInput } from '../../../src/canvas/input/pointer';
import { LONG_PRESS_MS } from '../../../src/canvas/input/touch';
import { ViewportController } from '../../../src/canvas/viewportController';
import { peekSelectedItems } from '../../../src/store/ui';
import { projectIndex } from '../../../src/model';
import { canvasProject, editorFor } from '../harness';

function setup(readOnly = false) {
  const editor = editorFor(canvasProject(), readOnly);
  const container = document.createElement('div');
  document.body.append(container);
  const viewport = new ViewportController(container, () => editor.store.project.peek());
  const state = createInteractionState();
  let reviewing = false;
  const input = new PointerInput({
    container,
    ...editor,
    viewport,
    state,
    spaceDown: () => false,
    reviewing: () => reviewing,
    containerTitles: () => new Map(),
  });
  const unbind = input.bind();
  const fire = (
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    x: number,
    y: number,
    id = 1,
  ) =>
    container.dispatchEvent(
      new PointerEvent(type, {
        pointerId: id,
        pointerType: 'touch',
        button: 0,
        clientX: x,
        clientY: y,
        bubbles: true,
      }),
    );
  const hold = () => vi.advanceTimersByTime(LONG_PRESS_MS);
  return {
    ...editor,
    container,
    viewport,
    state,
    input,
    fire,
    hold,
    setReviewing: (on: boolean) => (reviewing = on),
    markingRect: (id: string) => {
      const p = editor.store.project.peek();
      return p && projectIndex(p).markings.get(id)?.rect;
    },
    ids: () =>
      peekSelectedItems(editor.ui)
        .map((i) => `${i.kind}:${i.id}`)
        .sort(),
    cleanup: () => {
      unbind();
      input.destroy();
      container.remove();
    },
  };
}
type S = ReturnType<typeof setup>;

const holdAndDrag = (s: S, from: [number, number], to: [number, number]) => {
  s.fire('pointerdown', ...from);
  s.hold();
  s.fire('pointermove', (from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
  s.fire('pointermove', ...to);
  s.fire('pointerup', ...to);
};

afterEach(() => {
  vi.useRealTimers();
});

describe('PointerInput: touch long press', () => {
  it('hold then drag draws the marquee on empty space, over an unselected and over a selected item', () => {
    vi.useFakeTimers();
    const s = setup();
    // Empty space (outside the images).
    s.fire('pointerdown', 20, 900);
    s.hold();
    s.fire('pointermove', 60, 940);
    s.fire('pointermove', 90, 960);
    expect(s.state.marquee.value).not.toBeNull();
    s.fire('pointerup', 90, 960);
    expect(s.state.marquee.value).toBeNull();
    // Over an unselected item (M2), nothing is moved.
    const before = s.store.project.peek();
    s.fire('pointerdown', 250, 250);
    s.hold();
    s.fire('pointermove', 400, 400);
    s.fire('pointermove', 420, 420);
    expect(s.state.marquee.value).not.toBeNull();
    s.fire('pointerup', 420, 420);
    expect(s.store.project.peek()).toBe(before);
    // Over a selected item (M1), still the rectangle: no move.
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.fire('pointerdown', 150, 150);
    s.hold();
    s.fire('pointermove', 200, 160);
    s.fire('pointermove', 230, 170);
    expect(s.state.marquee.value).not.toBeNull();
    s.fire('pointerup', 230, 170);
    expect(s.store.project.peek()).toBe(before);
    s.cleanup();
  });

  it('the release adds the items entirely inside to the selection and the project does not change', () => {
    vi.useFakeTimers();
    const s = setup();
    const before = s.store.project.peek();
    holdAndDrag(s, [-50, -50], [1700, 900]);
    expect(s.ids()).toEqual(['image:I1', 'image:I2']);
    expect(s.store.project.peek()).toBe(before);
    s.cleanup();
  });

  it('hold then release opens the menu for the item under the finger and selects it', () => {
    vi.useFakeTimers();
    const s = setup();
    s.fire('pointerdown', 250, 250);
    s.hold();
    expect(s.ui.canvasMenu.value).toBeNull();
    s.fire('pointerup', 250, 250);
    expect(s.ui.selection.value).toEqual({ kind: 'marking', id: 'M2' });
    expect(s.ui.canvasMenu.value).toMatchObject({
      x: 250,
      y: 250,
      target: { kind: 'm', id: 'M2' },
    });
    s.cleanup();
  });

  it('the menu keeps a multi-selection that already has the item, and opens the point menu on empty space', () => {
    vi.useFakeTimers();
    const s = setup();
    holdAndDrag(s, [-50, -50], [1700, 900]);
    s.ui.canvasMenu.value = null;
    const selected = s.ui.selection.value;
    s.fire('pointerdown', 20, 20);
    s.hold();
    s.fire('pointerup', 20, 20);
    expect(s.ui.selection.value).toEqual(selected);
    expect(s.ids().length).toBeGreaterThan(1);
    expect((s.ui.canvasMenu.value as { target?: unknown } | null)?.target).toEqual({
      kind: 'i',
      id: 'I1',
    });
    s.ui.canvasMenu.value = null;
    s.fire('pointerdown', 20, 900);
    s.hold();
    s.fire('pointerup', 20, 900);
    expect(s.ui.canvasMenu.value).toMatchObject({ target: null });
    s.cleanup();
  });

  it('hold then drag on a resize handle resizes', () => {
    vi.useFakeTimers();
    const s = setup();
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.fire('pointerdown', 700, 600); // se corner of M1
    s.hold();
    s.fire('pointermove', 740, 640);
    s.fire('pointermove', 760, 660);
    expect(s.state.marquee.value).toBeNull();
    s.fire('pointerup', 760, 660);
    expect(s.markingRect('M1')).toMatchObject({ width: 660, height: 560 });
    s.cleanup();
  });

  it('in review the hold opens no menu and the drag pans', () => {
    vi.useFakeTimers();
    const s = setup();
    s.setReviewing(true);
    s.fire('pointerdown', 250, 250);
    s.hold();
    expect(s.state.pressRing.value).toBeNull();
    s.fire('pointerup', 250, 250);
    expect(s.ui.canvasMenu.value).toBeNull();
    s.fire('pointerdown', 250, 250);
    s.hold();
    s.fire('pointermove', 300, 300);
    s.fire('pointermove', 330, 330);
    expect(s.state.marquee.value).toBeNull();
    expect(s.viewport.viewport.value.x).toBe(80);
    s.fire('pointerup', 330, 330);
    s.cleanup();
  });

  it('with Comment armed the press pans, as for the mouse', () => {
    vi.useFakeTimers();
    const s = setup();
    s.ui.commentArm.value = { mode: 'navigate' };
    s.fire('pointerdown', 250, 250);
    s.hold();
    s.fire('pointermove', 300, 300);
    s.fire('pointermove', 330, 330);
    expect(s.state.marquee.value).toBeNull();
    expect(s.state.pressRing.value).toBeNull();
    s.fire('pointerup', 330, 330);
    expect(s.ui.canvasMenu.value).toBeNull();
    s.cleanup();
  });

  it('the native contextmenu of a touch is prevented and opens nothing', () => {
    const s = setup();
    s.fire('pointerdown', 250, 250);
    const event = new MouseEvent('contextmenu', {
      clientX: 250,
      clientY: 250,
      bubbles: true,
      cancelable: true,
    });
    s.container.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(s.ui.canvasMenu.value).toBeNull();
    s.fire('pointerup', 250, 250);
    s.cleanup();
  });

  it('a quick drag (no hold) keeps the behavior of T1: it pans', () => {
    vi.useFakeTimers();
    const s = setup();
    s.fire('pointerdown', 20, 900);
    s.fire('pointermove', 60, 900);
    s.fire('pointermove', 80, 900);
    expect(s.state.marquee.value).toBeNull();
    s.hold(); // The timer was disarmed by the move.
    expect(s.state.pressRing.value).toBeNull();
    s.fire('pointerup', 80, 900);
    expect(s.ui.canvasMenu.value).toBeNull();
    s.cleanup();
  });

  it('pressRing is set on hold and cleared on release, on cancel and when the marquee starts', () => {
    vi.useFakeTimers();
    const s = setup();
    s.fire('pointerdown', 250, 250);
    expect(s.state.pressRing.value).toBeNull();
    s.hold();
    expect(s.state.pressRing.value).toEqual({ x: 250, y: 250 });
    s.fire('pointerup', 250, 250);
    expect(s.state.pressRing.value).toBeNull();
    s.fire('pointerdown', 250, 250);
    s.hold();
    s.fire('pointercancel', 250, 250);
    expect(s.state.pressRing.value).toBeNull();
    s.fire('pointerdown', 250, 250);
    s.hold();
    s.fire('pointermove', 300, 300);
    expect(s.state.pressRing.value).toBeNull();
    s.fire('pointerup', 300, 300);
    s.cleanup();
  });

  it('a second finger disarms the long press', () => {
    vi.useFakeTimers();
    const s = setup();
    s.fire('pointerdown', 250, 250);
    s.fire('pointerdown', 300, 300, 2);
    s.hold();
    expect(s.state.pressRing.value).toBeNull();
    s.fire('pointerup', 300, 300, 2);
    s.fire('pointerup', 250, 250);
    expect(s.ui.canvasMenu.value).toBeNull();
    s.cleanup();
  });

  it('the mouse never arms the long press', () => {
    vi.useFakeTimers();
    const s = setup();
    s.container.dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: 250,
        clientY: 250,
        bubbles: true,
      }),
    );
    s.hold();
    expect(s.state.pressRing.value).toBeNull();
    s.cleanup();
  });
});
