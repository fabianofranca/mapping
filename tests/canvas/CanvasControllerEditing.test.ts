import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CanvasController } from '../../src/canvas/CanvasController';
import type { Frame } from '../../src/canvas/frame';
import type { OverlayRenderer } from '../../src/canvas/renderers/overlay';
import { createDisplayImages } from '../../src/store/displayImages';
import { setEditing } from '../../src/store/ui';
import { arrowProject } from '../model/arrowFixtures';
import { editorFor, installFakeCanvas } from './harness';

// The editing state in CanvasController (stage #3181, VE1, decisions 11 and 12): with `ui.editing` off (View) the frame is
// read-only, so the overlay shows no handle, and the host publishes `data-editing`.
describe('CanvasController: the editing state', () => {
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

  function setup(editing: boolean, readOnly = false) {
    const editor = editorFor(arrowProject(), readOnly, undefined, false, editing);
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 380 });
    Object.defineProperty(container, 'clientHeight', { value: 700 });
    document.body.append(container);
    const controller = new CanvasController({
      container,
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      ...editor,
    });
    controller.zoomTo(1); // The middle of an arrow stretch only gets a handle with room on the screen.
    const internals = controller as unknown as {
      overlay: OverlayRenderer;
      frame: { value: Frame };
    };
    flush();
    const shownCorners = () =>
      [...internals.overlay.handles.values()].filter((h) => h.visible()).length;
    const shownArrowHandles = () =>
      internals.overlay.arrowHandleCircles().filter((c) => c.visible()).length;
    return {
      ...editor,
      container,
      controller,
      internals,
      shownCorners,
      shownArrowHandles,
    };
  }

  it('Edit (the default of the harness): the frame is writable and the host says so', () => {
    const s = setup(true);
    s.ui.selection.value = { kind: 'marking', id: 'a1' };
    flush();
    expect(s.internals.frame.value.readOnly).toBe(false);
    expect(s.container.dataset.editing).toBe('true');
    expect(s.shownCorners()).toBe(4);
    expect(s.internals.overlay.linkHandle.visible()).toBe(true);
    s.controller.destroy();
  });

  it('View: the selected marking has its outline only, no corner or link handle; the host says so', () => {
    const s = setup(false);
    s.ui.selection.value = { kind: 'marking', id: 'a1' };
    flush();
    expect(s.internals.frame.value.readOnly).toBe(true);
    expect(s.container.dataset.editing).toBe('false');
    expect(s.shownCorners()).toBe(0);
    expect(s.internals.overlay.linkHandle.visible()).toBe(false);
    s.controller.destroy();
  });

  it('View: the frame is in Navigate even if the mode is still Draw', () => {
    const s = setup(false);
    s.ui.mode.value = 'draw';
    s.ui.selection.value = { kind: 'marking', id: 'a1' };
    flush();
    expect(s.internals.frame.value.mode).toBe('navigate');
    s.controller.destroy();
  });

  it('View: the selected arrow has no handles', () => {
    const s = setup(false);
    s.ui.selection.value = { kind: 'arrow', id: 'r1' };
    flush();
    expect(s.shownArrowHandles()).toBe(0);
    s.controller.destroy();
  });

  it('going back to Edit brings the handles back, and View hides them again', () => {
    const s = setup(false);
    s.ui.selection.value = { kind: 'marking', id: 'a1' };
    flush();
    expect(s.shownCorners()).toBe(0);
    setEditing(s.ui, true);
    flush();
    expect(s.container.dataset.editing).toBe('true');
    expect(s.shownCorners()).toBe(4);
    expect(s.internals.overlay.linkHandle.visible()).toBe(true);
    s.ui.selection.value = { kind: 'arrow', id: 'r1' };
    flush();
    expect(s.shownArrowHandles()).toBe(3);
    setEditing(s.ui, false);
    flush();
    expect(s.container.dataset.editing).toBe('false');
    expect(s.shownArrowHandles()).toBe(0);
    s.controller.destroy();
  });

  it("a locked store keeps `data-editing` true: the attribute is the person's state, not the lock", () => {
    const s = setup(true, true);
    flush();
    expect(s.internals.frame.value.readOnly).toBe(true);
    expect(s.container.dataset.editing).toBe('true');
    // Toggling while locked still republishes the attribute.
    setEditing(s.ui, false);
    flush();
    expect(s.container.dataset.editing).toBe('false');
    s.controller.destroy();
  });
});
