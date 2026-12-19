import { afterEach, describe, expect, it } from 'vitest';
import { createInteractionState } from '../../../src/canvas/frame';
import { PointerInput } from '../../../src/canvas/input/pointer';
import type { LayerMarkerTarget } from '../../../src/canvas/input/layerMarkerPointer';
import { ViewportController } from '../../../src/canvas/viewportController';
import { setEditing } from '../../../src/store/ui';
import { canvasProject, editorFor } from '../harness';

// The click on a layer marker pill (stage #5127, LM6, decisions 33 and 34). `layerMarkerAt` is the controller's view of
// the pills (tested with CanvasController); here it answers for two pills on M1 (x 100..700, y 100..600), so the tests
// are about what the pointer does with the answer. Viewport 1:1 at (0, 0).

const BOX = { x: 100, y: 100, width: 600, height: 500 };
const EVENTS: LayerMarkerTarget = { markingId: 'M1', layerIds: ['EV'], box: BOX };
const MORE: LayerMarkerTarget = { markingId: 'M1', layerIds: ['L4', 'L5'], box: BOX };

function setup() {
  const editor = editorFor(canvasProject());
  const container = document.createElement('div');
  document.body.append(container);
  const viewport = new ViewportController(container, () => editor.store.project.peek());
  const input = new PointerInput({
    container,
    ...editor,
    viewport,
    state: createInteractionState(),
    spaceDown: () => false,
    layerMarkerAt: (c) => {
      const near = (x: number, y: number) =>
        Math.abs(c.x - x) <= 20 && Math.abs(c.y - y) <= 10;
      if (near(300, 600)) return EVENTS;
      if (near(360, 600)) return MORE;
      // Over M1's bottom-right corner handle (700, 600).
      if (near(700, 600)) return EVENTS;
      return null;
    },
  });
  const unbind = input.bind();
  const fire = (type: string, x: number, y: number, pointerType = 'mouse') =>
    container.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType,
        button: 0,
        clientX: x,
        clientY: y,
        bubbles: true,
      }),
    );
  return {
    ...editor,
    container,
    click: (x: number, y: number, pointerType = 'mouse') => {
      fire('pointerdown', x, y, pointerType);
      fire('pointerup', x, y, pointerType);
    },
    drag: (x0: number, y0: number, x1: number, y1: number) => {
      fire('pointerdown', x0, y0);
      fire('pointermove', x1, y1);
      fire('pointerup', x1, y1);
    },
    move: (x: number, y: number) => fire('pointermove', x, y),
    destroy: () => {
      unbind();
      container.remove();
    },
  };
}

let current: ReturnType<typeof setup> | null = null;
afterEach(() => current?.destroy());

describe('the click on a layer marker pill', () => {
  it('opens the popover of the layer for the marking and keeps the selection', () => {
    const s = (current = setup());
    s.ui.selection.value = { kind: 'marking', id: 'M3' };
    s.click(300, 600);
    expect(s.ui.layerMarkerPopover.value).toEqual(EVENTS);
    expect(s.ui.selection.value).toEqual({ kind: 'marking', id: 'M3' });
  });

  it('opens the hidden layers on "+N"', () => {
    const s = (current = setup());
    s.click(360, 600);
    expect(s.ui.layerMarkerPopover.value?.layerIds).toEqual(['L4', 'L5']);
  });

  it('wins over the marking below, in View too', () => {
    const s = (current = setup());
    setEditing(s.ui, false);
    s.click(300, 600);
    expect(s.ui.layerMarkerPopover.value).toEqual(EVENTS);
    expect(s.ui.selection.value).toBeNull();
  });

  it('a click elsewhere does not open it', () => {
    const s = (current = setup());
    s.click(400, 300);
    expect(s.ui.layerMarkerPopover.value).toBeNull();
  });

  it('yields to a corner handle of the selected marking in Edit: it resizes', () => {
    const s = (current = setup());
    s.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.drag(700, 600, 740, 640);
    expect(s.ui.layerMarkerPopover.value).toBeNull();
    const rect = s.store.project.peek()?.markings.find((m) => m.id === 'M1')?.rect;
    expect(rect?.width).toBe(640);
    expect(rect?.height).toBe(540);
  });

  it('a drag that starts on the pill pans and opens nothing', () => {
    const s = (current = setup());
    s.drag(300, 600, 340, 640);
    expect(s.ui.layerMarkerPopover.value).toBeNull();
    const rect = s.store.project.peek()?.markings.find((m) => m.id === 'M1')?.rect;
    expect(rect?.x).toBe(100);
  });

  it('a tap on a touch screen opens it too', () => {
    const s = (current = setup());
    s.click(300, 600, 'touch');
    expect(s.ui.layerMarkerPopover.value).toEqual(EVENTS);
  });

  it('the cursor is a pointer over the pill', () => {
    const s = (current = setup());
    s.move(300, 600);
    expect(s.container.style.cursor).toBe('pointer');
  });
});
