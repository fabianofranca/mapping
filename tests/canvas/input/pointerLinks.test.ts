import { signal } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pinPlaces, type PinPlace } from '../../../src/canvas/commentPins';
import { createInteractionState } from '../../../src/canvas/frame';
import { PointerInput } from '../../../src/canvas/input/pointer';
import { ViewportController } from '../../../src/canvas/viewportController';
import { createEditorDerived } from '../../../src/store/derived';
import { selectedThreadId } from '../../../src/store/threadUi';
import { setEditing } from '../../../src/store/ui';
import { AGENT, HUMAN, T0, T1, message, sampleThread } from '../../model/threadFixtures';
import { canvasProject, editorFor } from '../harness';

// RN4 (#4200, decision 12 of #4150): the pointer cursor over a link and the click that opens it. `linkAt` is the
// controller's view of the drawing (tested in links.test.ts); here it answers for a box at (150, 130) of the
// selected marking, so the tests are about what the pointer does with the answer. Viewport 1:1 at (0, 0).

const LINK = 'https://example.com';

const PIN_THREAD = sampleThread({
  id: 't1',
  anchor: { kind: 'marking', id: 'M1' },
  messages: [message('a', T0, HUMAN, 'subject'), message('b', T1, AGENT, 'ok')],
});

function setup(options: { pin?: boolean } = {}) {
  const base = editorFor(canvasProject());
  const derived = createEditorDerived(base.store, base.ui, undefined, undefined, {
    threads: signal(options.pin ? [PIN_THREAD] : []),
    copyId: null,
    identity: signal(null),
  });
  const editor = { ...base, derived };
  const container = document.createElement('div');
  document.body.append(container);
  const viewport = new ViewportController(container, () => editor.store.project.peek());
  const openLink = vi.fn<(href: string) => void>();
  const linkAt = (c: { x: number; y: number }) =>
    editor.ui.selection.peek()?.id === 'M1' &&
    ((c.x >= 140 && c.x <= 160 && c.y >= 120 && c.y <= 140) ||
      // Under the conversation pin at M1's top right corner.
      (c.x >= 700 && c.x <= 740 && c.y >= 80 && c.y <= 100) ||
      // Over M2, a child marking inside M1.
      (c.x >= 210 && c.x <= 230 && c.y >= 210 && c.y <= 230))
      ? LINK
      : null;
  let pins: readonly PinPlace[] = [];
  const input = new PointerInput({
    container,
    ...editor,
    viewport,
    state: createInteractionState(),
    spaceDown: () => false,
    linkAt,
    openLink,
    pinAt: (c) =>
      pins.find(
        (p) =>
          c.x >= p.origin.x &&
          c.x <= p.origin.x + 40 &&
          c.y >= p.origin.y - 20 &&
          c.y <= p.origin.y,
      ) ?? null,
  });
  const unbind = input.bind();
  const placePins = () => {
    const project = editor.store.project.peek();
    if (project)
      pins = pinPlaces(
        project,
        derived.threads.pins.peek(),
        derived.markingVisibility.peek(),
      );
  };
  const fire = (type: string, x: number, y: number) =>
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
  return {
    ...editor,
    container,
    openLink,
    placePins,
    move: (x: number, y: number) => fire('pointermove', x, y),
    click: (x: number, y: number) => {
      fire('pointerdown', x, y);
      fire('pointerup', x, y);
    },
    drag: (x0: number, y0: number, x1: number, y1: number) => {
      fire('pointerdown', x0, y0);
      fire('pointermove', x1, y1);
      fire('pointerup', x1, y1);
    },
    destroy: () => {
      unbind();
      container.remove();
    },
  };
}

let current: ReturnType<typeof setup> | null = null;
afterEach(() => current?.destroy());

describe('the cursor over a link', () => {
  it('is a pointer over a link box of the selected marking, in Edit and in View', () => {
    const s = (current = setup());
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.move(150, 130);
    expect(s.container.style.cursor).toBe('pointer');
    s.move(300, 400);
    expect(s.container.style.cursor).toBe('move');
    setEditing(s.ui, false);
    s.move(150, 130);
    expect(s.container.style.cursor).toBe('pointer');
  });

  it('is the usual one when the marking is not selected', () => {
    const s = (current = setup());
    s.move(150, 130);
    expect(s.container.style.cursor).not.toBe('pointer');
  });

  it('yields to the resize handles of the selection', () => {
    const s = (current = setup());
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    // M1's top-left corner (100,100) is a handle; the link box answers there too.
    const input = s as unknown as { container: HTMLElement };
    input.container.style.cursor = '';
    s.move(100, 100);
    expect(s.container.style.cursor).toBe('nwse-resize');
  });
});

describe('the click on a link', () => {
  it('opens it on the selected marking, with no change in the selection', () => {
    const s = (current = setup());
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.click(150, 130);
    expect(s.openLink).toHaveBeenCalledExactlyOnceWith(LINK);
    expect(s.ui.selection.peek()).toEqual({ kind: 'marking', id: 'M1' });
  });

  it('opens it in View too', () => {
    const s = (current = setup());
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    setEditing(s.ui, false);
    s.click(150, 130);
    expect(s.openLink).toHaveBeenCalledWith(LINK);
  });

  it('the first click on an unselected marking only selects it', () => {
    const s = (current = setup());
    s.click(150, 130);
    expect(s.openLink).not.toHaveBeenCalled();
    expect(s.ui.selection.peek()).toEqual({ kind: 'marking', id: 'M1' });
  });

  it('a drag from the link moves the marking and opens nothing', () => {
    const s = (current = setup());
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.drag(150, 130, 190, 170);
    expect(s.openLink).not.toHaveBeenCalled();
    const moved = s.store.project.peek()?.markings.find((m) => m.id === 'M1');
    expect(moved?.rect.x).toBe(140);
    expect(moved?.rect.y).toBe(140);
  });

  it('a click elsewhere on the selected marking opens nothing', () => {
    const s = (current = setup());
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.click(400, 400);
    expect(s.openLink).not.toHaveBeenCalled();
  });

  it('a click with the multi-select modifier does not open it', () => {
    const s = (current = setup());
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.container.dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: 150,
        clientY: 130,
        shiftKey: true,
        bubbles: true,
      }),
    );
    s.container.dispatchEvent(
      new PointerEvent('pointerup', {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: 150,
        clientY: 130,
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(s.openLink).not.toHaveBeenCalled();
  });

  it('a child marking over the link box gets the click and the cursor', () => {
    const s = (current = setup());
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.move(220, 220);
    expect(s.container.style.cursor).not.toBe('pointer');
    s.click(220, 220);
    expect(s.openLink).not.toHaveBeenCalled();
    expect(s.ui.selection.peek()).toEqual({ kind: 'marking', id: 'M2' });
  });

  it('the second click of a double click does not open it again', () => {
    const s = (current = setup());
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.click(150, 130);
    s.click(150, 130);
    expect(s.openLink).toHaveBeenCalledTimes(1);
  });

  it('a conversation pin over the link keeps its own click', () => {
    const s = (current = setup({ pin: true }));
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.ui.canvasFilter.value = { ...s.ui.canvasFilter.value, comments: true };
    s.placePins();
    s.move(715, 90);
    expect(s.container.style.cursor).toBe('pointer');
    s.click(715, 90);
    expect(s.openLink).not.toHaveBeenCalled();
    expect(selectedThreadId(s.ui)).toBe('t1');
  });
});
