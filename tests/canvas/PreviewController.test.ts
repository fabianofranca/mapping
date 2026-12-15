import Konva from 'konva';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CanvasController } from '../../src/canvas/CanvasController';
import { PointerInput } from '../../src/canvas/input/pointer';
import { PreviewController } from '../../src/canvas/PreviewController';
import { readCanvasTokens } from '../../src/canvas/theme';
import { createCanvasViewState } from '../../src/canvas/viewState';
import {
  NO_DRAWINGS,
  approximateMeasurer,
  createArrow,
  createMarking,
  type Project,
} from '../../src/model';
import { projectInPerspective } from '../../src/store/perspectiveShown';
import { createDisplayImages } from '../../src/store/displayImages';
import { textMeasurer } from '../../src/store/textMeasure';
import { pagesProject } from '../store/pageHarness';
import { editorFor, installFakeCanvas } from './harness';

// Read-only preview of a cross-page reference (stage #883, PG3, decision 13): a Konva stage of its
// own that draws one root group of the project framed on one item, with no gestures.

describe('PreviewController', () => {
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
  afterEach(() => {
    textMeasurer.value = approximateMeasurer;
    document.body.replaceChildren();
  });

  /** Page 2 of the pages project, plus a second marking in I3 and an arrow between the two. */
  function cutProject(): Project {
    let p = pagesProject();
    p = createMarking(p, {
      id: 'M6',
      containerId: 'I3',
      rect: { x: 300, y: 300, width: 100, height: 100 },
    });
    p = createArrow(p, { id: 'AR1', from: 'M5', to: 'M6' });
    const cut = projectInPerspective(p, null, 'PG2');
    if (!cut) throw new Error('no cut');
    return cut;
  }

  function mount(itemId = 'M5', project = cutProject()) {
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 800 });
    Object.defineProperty(container, 'clientHeight', { value: 600 });
    document.body.append(container);
    const display = createDisplayImages<ImageBitmap>(() => new Promise(() => undefined));
    const controller = new PreviewController({
      container,
      project,
      itemId,
      display,
      drawings: NO_DRAWINGS,
    });
    flush();
    const internals = controller as unknown as {
      stage: Konva.Stage;
      markings: { node(id: string): unknown };
      arrows: { painted: number };
      frame: { tokens: unknown } | null;
    };
    return { container, display, controller, internals, project };
  }

  it('draws the root and what is inside, and nothing from the other page', () => {
    const { internals } = mount();
    for (const id of ['M5', 'M6']) expect(internals.markings.node(id)).toBeDefined();
    for (const id of ['M1', 'M2', 'M3', 'M4']) {
      expect(internals.markings.node(id)).toBeUndefined();
    }
    expect(internals.arrows.painted).toBe(1);
    const images = internals.stage.getLayers()[0]?.getChildren() ?? [];
    expect(images).toHaveLength(1);
  });

  it('frames the item: it is centered and the scale never goes above 1', () => {
    const { controller } = mount('M5');
    const v = controller.viewport;
    // M5 is (0,0,100,100) on I3 at the origin.
    expect(v.x + 50 * v.scale).toBeCloseTo(400);
    expect(v.y + 50 * v.scale).toBeCloseTo(300);
    expect(v.scale).toBe(1);
  });

  describe('frame and outlines (stage #3206, RV6)', () => {
    const FRAME = { x: 0, y: 0, width: 400, height: 200 };

    function mountFramed(
      extra: Partial<ConstructorParameters<typeof PreviewController>[0]>,
    ) {
      const container = document.createElement('div');
      Object.defineProperty(container, 'clientWidth', { value: 200 });
      Object.defineProperty(container, 'clientHeight', { value: 132 });
      document.body.append(container);
      const controller = new PreviewController({
        container,
        project: cutProject(),
        itemId: 'M5',
        display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
        drawings: NO_DRAWINGS,
        ...extra,
      });
      flush();
      const stage = (controller as unknown as { stage: Konva.Stage }).stage;
      return { controller, stage };
    }

    it('frames the given rectangle in canvas units, centered, instead of the item', () => {
      const { controller } = mountFramed({ frame: FRAME });
      const v = controller.viewport;
      // The frame fits the 200×132 box: its center lands on the center of the box.
      expect(v.x + 200 * v.scale).toBeCloseTo(100);
      expect(v.y + 100 * v.scale).toBeCloseTo(66);
      expect(v.scale).toBeGreaterThan(0);
      expect(v.scale).toBeLessThanOrEqual(1);
      // The whole frame is inside the box.
      expect(400 * v.scale).toBeLessThanOrEqual(200);
      expect(200 * v.scale).toBeLessThanOrEqual(132);
    });

    it('two previews with the same frame and the same size share one scale, whatever the item', () => {
      const first = mountFramed({ frame: FRAME, itemId: 'M5' });
      const second = mountFramed({ frame: FRAME, itemId: 'M6' });
      expect(second.controller.viewport).toEqual(first.controller.viewport);
    });

    it('a new frame through update moves the viewport', () => {
      const { controller } = mountFramed({ frame: FRAME });
      const before = controller.viewport.scale;
      controller.update({ frame: { x: 0, y: 0, width: 40, height: 20 } });
      expect(controller.viewport.scale).toBeGreaterThan(before);
    });

    it('draws an out outline dashed in cv-review-out and an in outline solid in cv-review-in', () => {
      const { stage } = mountFramed({
        frame: FRAME,
        outlines: [
          { rect: { x: 10, y: 10, width: 100, height: 50 }, kind: 'out' },
          { rect: { x: 60, y: 20, width: 100, height: 50 }, kind: 'in' },
        ],
      });
      const tokens = readCanvasTokens();
      const lines = stage.find('.preview-outline') as Konva.Rect[];
      const out = lines.find((n) => n.stroke() === tokens.reviewOut);
      const inn = lines.find((n) => n.stroke() === tokens.reviewIn);
      expect(out?.dash().length).toBeGreaterThan(0);
      expect(out?.x()).toBe(10);
      expect(inn?.dash() ?? []).toHaveLength(0);
      expect(inn?.x()).toBe(60);
    });

    it('with outlines the item is not drawn as selected, and without them the outlines are gone', () => {
      const { controller, stage } = mountFramed({
        frame: FRAME,
        outlines: [{ rect: { x: 0, y: 0, width: 100, height: 100 }, kind: 'in' }],
      });
      const frame = (controller as unknown as { frame: { items: unknown[] } }).frame;
      expect(frame.items).toHaveLength(0);
      controller.update({ outlines: [] });
      flush();
      expect(stage.find('.preview-outline')).toHaveLength(0);
    });
  });

  it('a large item is fitted between the group fit and 1', () => {
    const { controller } = mount('I3');
    const v = controller.viewport;
    expect(v.scale).toBeLessThan(1);
    expect(v.scale).toBeGreaterThan(0.13);
    expect(v.x + 500 * v.scale).toBeCloseTo(400);
    expect(v.y + 500 * v.scale).toBeCloseTo(300);
  });

  it('frames an arrow by its stroke box and follows update()', () => {
    const { controller, project } = mount('AR1');
    expect(controller.viewport.scale).toBeLessThanOrEqual(1);
    controller.update({ itemId: 'M6', project });
    flush();
    const v = controller.viewport;
    expect(v.x + 350 * v.scale).toBeCloseTo(400);
    expect(v.y + 350 * v.scale).toBeCloseTo(300);
  });

  it('is read-only: nothing listens and no pointer or wheel handling exists', () => {
    const add = vi.spyOn(HTMLElement.prototype, 'addEventListener');
    const bind = vi.spyOn(PointerInput.prototype, 'bind');
    const { container, internals } = mount();
    const types = add.mock.calls
      .filter((_, i) => add.mock.contexts[i] === container)
      .map(([type]) => type as string);
    add.mockRestore();
    bind.mockRestore();
    expect(internals.stage.listening()).toBe(false);
    for (const layer of internals.stage.getLayers())
      expect(layer.listening()).toBe(false);
    expect(bind).not.toHaveBeenCalled();
    expect(types).not.toContain('pointerdown');
    expect(types).not.toContain('wheel');
    const before = internals.stage.getLayers().map((l) => l.getChildren().length);
    container.dispatchEvent(new Event('wheel'));
    container.dispatchEvent(new Event('pointerdown'));
    flush();
    expect(internals.stage.getLayers().map((l) => l.getChildren().length)).toEqual(
      before,
    );
  });

  it('leaves nothing behind: no stage, no retain, main canvas untouched', () => {
    const editor = editorFor();
    const mainHost = document.createElement('div');
    Object.defineProperty(mainHost, 'clientWidth', { value: 800 });
    Object.defineProperty(mainHost, 'clientHeight', { value: 600 });
    document.body.append(mainHost);
    const display = createDisplayImages<ImageBitmap>(() => new Promise(() => undefined));
    const main = new CanvasController({
      container: mainHost,
      store: editor.store,
      actions: editor.actions,
      display,
      ui: editor.ui,
      derived: editor.derived,
      view: createCanvasViewState(),
    });
    flush();
    const mainStage = (main as unknown as { stage: Konva.Stage }).stage;
    const layersBefore = mainStage.getLayers().length;
    const stagesBefore = Konva.stages.length;
    const measurerBefore = textMeasurer.peek();
    const retain = vi.spyOn(display, 'retain');

    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: 400 });
    Object.defineProperty(host, 'clientHeight', { value: 300 });
    document.body.append(host);
    const preview = new PreviewController({
      container: host,
      project: cutProject(),
      itemId: 'M5',
      display,
      drawings: NO_DRAWINGS,
    });
    flush();
    expect(Konva.stages.length).toBe(stagesBefore + 1);
    expect(mainStage.getLayers()).toHaveLength(layersBefore);
    preview.destroy();
    flush();

    expect(host.children).toHaveLength(0);
    expect(Konva.stages.length).toBe(stagesBefore);
    expect(retain).not.toHaveBeenCalled();
    expect(textMeasurer.peek()).toBe(measurerBefore);
    expect(mainStage.getLayers()).toHaveLength(layersBefore);
    expect(layersBefore).toBe(5);
    main.destroy();
  });

  it('reads the theme tokens from readCanvasTokens()', () => {
    const { internals } = mount();
    expect(internals.frame?.tokens).toEqual(readCanvasTokens());
  });

  describe('package images (DX5)', () => {
    function fakeImages() {
      let listener: ((key: string) => void) | null = null;
      const images = {
        resolve: vi.fn(() => ({ state: 'loading' as const })),
        subscribe: vi.fn((l: (key: string) => void) => {
          listener = l;
          return () => {
            listener = null;
          };
        }),
        drop: vi.fn(),
        clear: vi.fn(),
        size: 0,
        bytes: 0,
      };
      return {
        images,
        emit: (key: string) => listener?.(key),
        has: () => listener !== null,
      };
    }

    it('redoes the drawings that cite an image when it finishes, in one frame, and stops listening when destroyed', () => {
      const { images, emit, has } = fakeImages();
      const container = document.createElement('div');
      Object.defineProperty(container, 'clientWidth', { value: 800 });
      Object.defineProperty(container, 'clientHeight', { value: 600 });
      document.body.append(container);
      const controller = new PreviewController({
        container,
        project: cutProject(),
        itemId: 'M5',
        display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
        drawings: NO_DRAWINGS,
        packageImages: images,
      });
      flush();
      const layer = (
        controller as unknown as {
          componentLayer: { refreshPackageImages(keys: ReadonlySet<string>): boolean };
        }
      ).componentLayer;
      const refresh = vi.spyOn(layer, 'refreshPackageImages');
      expect(has()).toBe(true);
      emit('lib\0images/logo.png');
      emit('lib\0images/logo.png');
      expect(frames).toHaveLength(1);
      flush();
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(refresh.mock.calls[0]?.[0]).toEqual(new Set(['lib\0images/logo.png']));
      controller.destroy();
      expect(has()).toBe(false);
    });
  });

  describe('interactive: zoom, pan and refit (stage #5229, RV5, D6 and D26)', () => {
    function mountInteractive(interactive = true) {
      const m = mount('M5');
      // `mount` builds a plain controller; build the interactive one on its own container.
      m.controller.destroy();
      const container = document.createElement('div');
      Object.defineProperty(container, 'clientWidth', { value: 800 });
      Object.defineProperty(container, 'clientHeight', { value: 600 });
      document.body.append(container);
      const controller = new PreviewController({
        container,
        project: cutProject(),
        itemId: 'M5',
        display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
        drawings: NO_DRAWINGS,
        interactive,
      });
      flush();
      return { container, controller };
    }
    const pointer = (type: string, x: number, y: number) =>
      new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, button: 0 });

    it('does nothing on a wheel, a drag or a double click when it is not interactive', () => {
      const { container, controller } = mountInteractive(false);
      const start = controller.viewport;
      container.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -100, cancelable: true }),
      );
      container.dispatchEvent(pointer('pointerdown', 10, 10));
      container.dispatchEvent(pointer('pointermove', 60, 60));
      container.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      flush();
      expect(controller.viewport).toEqual(start);
    });

    it('the wheel zooms at the pointer and cancels the page scroll', () => {
      const { container, controller } = mountInteractive();
      const start = controller.viewport;
      const wheel = new WheelEvent('wheel', {
        deltaY: -100,
        clientX: 400,
        clientY: 300,
        cancelable: true,
      });
      container.dispatchEvent(wheel);
      flush();
      expect(wheel.defaultPrevented).toBe(true);
      expect(controller.viewport.scale).toBeGreaterThan(start.scale);
      // The canvas point under the pointer stays under it.
      const under = (v: typeof start) => (400 - v.x) / v.scale;
      expect(under(controller.viewport)).toBeCloseTo(under(start));
      container.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: 400,
          clientX: 400,
          clientY: 300,
          cancelable: true,
        }),
      );
      flush();
      expect(controller.viewport.scale).toBeLessThan(start.scale * 1.25);
    });

    it('dragging pans by the pointer movement, and stops on release', () => {
      const { container, controller } = mountInteractive();
      const start = controller.viewport;
      container.dispatchEvent(pointer('pointerdown', 100, 100));
      container.dispatchEvent(pointer('pointermove', 130, 120));
      flush();
      expect(controller.viewport).toEqual({
        x: start.x + 30,
        y: start.y + 20,
        scale: start.scale,
      });
      container.dispatchEvent(pointer('pointerup', 130, 120));
      container.dispatchEvent(pointer('pointermove', 200, 200));
      flush();
      expect(controller.viewport.x).toBe(start.x + 30);
    });

    it('a double click refits the frame', () => {
      const { container, controller } = mountInteractive();
      const start = controller.viewport;
      container.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -200, cancelable: true }),
      );
      container.dispatchEvent(pointer('pointerdown', 0, 0));
      container.dispatchEvent(pointer('pointermove', 50, 50));
      container.dispatchEvent(pointer('pointerup', 50, 50));
      flush();
      expect(controller.viewport).not.toEqual(start);
      container.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      flush();
      expect(controller.viewport).toEqual(start);
    });

    it('zoomIn, zoomOut and fit are the buttons: about the center, and fit goes back', () => {
      const { controller } = mountInteractive();
      const start = controller.viewport;
      controller.zoomIn();
      flush();
      const zoomed = controller.viewport;
      expect(zoomed.scale).toBeGreaterThan(start.scale);
      // The box center stays fixed.
      expect((400 - zoomed.x) / zoomed.scale).toBeCloseTo((400 - start.x) / start.scale);
      controller.zoomOut();
      controller.zoomOut();
      flush();
      expect(controller.viewport.scale).toBeLessThan(start.scale);
      controller.fit();
      flush();
      expect(controller.viewport).toEqual(start);
    });

    it('draws at most once per frame, however many events come in', () => {
      const { container } = mountInteractive();
      for (let i = 0; i < 5; i++) {
        container.dispatchEvent(
          new WheelEvent('wheel', { deltaY: -10, cancelable: true }),
        );
      }
      container.dispatchEvent(pointer('pointerdown', 0, 0));
      container.dispatchEvent(pointer('pointermove', 5, 5));
      expect(frames).toHaveLength(1);
      flush();
    });

    it('keeps the person’s zoom when only the project changes (the side switch), and refits on a new item', () => {
      const { controller } = mountInteractive();
      controller.zoomIn();
      flush();
      const zoomed = controller.viewport;
      controller.update({ project: cutProject() });
      flush();
      expect(controller.viewport).toEqual(zoomed);
      controller.update({ itemId: 'M6' });
      flush();
      expect(controller.viewport).not.toEqual(zoomed);
    });

    it('removes its listeners on destroy', () => {
      const { container, controller } = mountInteractive();
      controller.destroy();
      const wheel = new WheelEvent('wheel', { deltaY: -100, cancelable: true });
      container.dispatchEvent(wheel);
      expect(wheel.defaultPrevented).toBe(false);
    });
  });
});
