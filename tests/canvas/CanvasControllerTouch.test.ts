// A finger's press shows the hover feedback in place of the mouse hover (T2, decision 13 of #4733).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CanvasController } from '../../src/canvas/CanvasController';
import type { InteractionState } from '../../src/canvas/frame';
import { createDisplayImages } from '../../src/store/displayImages';
import { editorFor, installFakeCanvas } from './harness';

describe('CanvasController: touch press feedback', () => {
  const frames: FrameRequestCallback[] = [];
  const flush = () => {
    while (frames.length > 0) for (const frame of frames.splice(0)) frame(0);
  };
  beforeAll(() => {
    installFakeCanvas();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
  });
  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function setup() {
    const editor = editorFor();
    const display = createDisplayImages<ImageBitmap>(() => new Promise(() => undefined));
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 380 });
    Object.defineProperty(container, 'clientHeight', { value: 700 });
    document.body.append(container);
    const controller = new CanvasController({ container, display, ...editor });
    const state = (controller as unknown as { state: InteractionState }).state;
    flush();
    controller.zoomTo(1);
    controller.centerOnPoint({ x: 250, y: 250 }); // M2's center is at the center of the screen
    flush();
    const send = (
      type: 'pointerdown' | 'pointerup' | 'pointercancel',
      kind: string,
      x = 190,
      y = 350,
    ) =>
      container.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: kind,
          clientX: x,
          clientY: y,
        }),
      );
    return { ...editor, controller, state, send };
  }

  it('a touch press on a locked marking shows its padlock; the release clears it', () => {
    const { controller, actions, state, send } = setup();
    actions.setMarkingLocked('M2', true);
    send('pointerdown', 'touch');
    expect(state.hoverLock.value).toEqual({ kind: 'marking', id: 'M2' });
    send('pointerup', 'touch');
    expect(state.hoverLock.value).toBeNull();
    controller.destroy();
  });

  it('the cancel clears it too', () => {
    const { controller, actions, state, send } = setup();
    actions.setMarkingLocked('M2', true);
    send('pointerdown', 'touch');
    send('pointercancel', 'touch');
    expect(state.hoverLock.value).toBeNull();
    controller.destroy();
  });

  it('the mouse press does not run the touch feedback (its hover is unchanged)', () => {
    const { controller, actions, state, send } = setup();
    actions.setMarkingLocked('M2', true);
    send('pointerdown', 'mouse');
    expect(state.hoverLock.value).toBeNull();
    controller.destroy();
  });
});
