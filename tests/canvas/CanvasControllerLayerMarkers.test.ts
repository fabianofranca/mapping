import type Konva from 'konva/lib/Core';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CanvasController } from '../../src/canvas/CanvasController';
import type { LayerMarkerRenderer } from '../../src/canvas/renderers/layerMarkers';
import {
  addAnnotation,
  addLayer,
  approximateMeasurer,
  setLayerIcon,
  type Project,
} from '../../src/model';
import { setCanvasFilter, toggleMarkers } from '../../src/store/canvasFilter';
import { createDisplayImages } from '../../src/store/displayImages';
import { textMeasurer } from '../../src/store/textMeasure';
import { canvasProject, editorFor, installFakeCanvas } from './harness';

// The layer marker pill in CanvasController (stage #5127, LM5, decisions 30 to 32): data, visibility, the preview, the
// level of detail, the test attributes and no cost on pan and zoom.

const SET = {
  format: 'mapping-icons',
  formatVersion: 4,
  viewBox: [24, 24],
  icons: { bolt: { paths: [{ d: 'M0 0h24v24H0z' }] } },
};

function withMarkers(): Project {
  let p = canvasProject();
  p = {
    ...p,
    iconPacks: [{ id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: SET }],
  } as unknown as Project;
  p = addLayer(p, { id: 'EV', name: 'Events', color: '#FB8C00' });
  p = setLayerIcon(p, 'EV', { pack: 'brand', name: 'bolt' });
  p = addAnnotation(p, { id: 'E1', markingId: 'M1', layerId: 'EV', name: 'Click' });
  p = addAnnotation(p, { id: 'E2', markingId: 'M1', layerId: 'EV', name: 'Press' });
  return p;
}

describe('CanvasController: layer markers', () => {
  const frames: FrameRequestCallback[] = [];
  let rafCalls = 0;
  const flush = () => {
    while (frames.length > 0) for (const frame of frames.splice(0)) frame(0);
  };

  beforeAll(() => {
    installFakeCanvas();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCalls++;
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
  });

  function setup(project: Project = withMarkers()) {
    const base = editorFor(project);
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1200 });
    Object.defineProperty(container, 'clientHeight', { value: 900 });
    document.body.append(container);
    const controller = new CanvasController({
      container,
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      ...base,
    });
    flush();
    const internals = controller as unknown as { markerLayer: LayerMarkerRenderer };
    return { ...base, controller, internals, container };
  }

  it('shows the pill on the marking with items of the icon layer', () => {
    const { controller, internals, container } = setup();
    expect(internals.markerLayer.size).toBe(1);
    expect(container.dataset.layerMarkers).toBe('1');
    expect(container.dataset.layerMarkerBoxes).toMatch(
      /^M1 EV [\d.-]+ [\d.-]+ [\d.]+ [\d.]+$/,
    );
    const place = internals.markerLayer.places[0];
    expect(place?.markingId).toBe('M1');
    expect(place?.entries[0]?.count).toBe(2);
    controller.destroy();
  });

  it('hides with the layer unchecked in "Layer markers" and comes back', () => {
    const { controller, internals, ui, container } = setup();
    toggleMarkers(ui, 'EV');
    flush();
    expect(internals.markerLayer.size).toBe(0);
    expect(container.dataset.layerMarkers).toBe('0');
    expect(container.dataset.layerMarkerBoxes).toBeUndefined();
    toggleMarkers(ui, 'EV');
    flush();
    expect(internals.markerLayer.size).toBe(1);
    controller.destroy();
  });

  it('is independent of the Markings item of the filter', () => {
    const { controller, internals, ui } = setup();
    setCanvasFilter(ui, { markings: false });
    flush();
    expect(internals.markerLayer.size).toBe(1);
    controller.destroy();
  });

  it('follows a drag preview of the marking', () => {
    const { controller, internals, store } = setup();
    const before = internals.markerLayer.places[0]!.box;
    expect(store.beginGesture().ok).toBe(true);
    store.updateGesture((p) => ({
      ...p,
      markings: p.markings.map((m) =>
        m.id === 'M1' ? { ...m, rect: { ...m.rect, x: m.rect.x + 40 } } : m,
      ),
    }));
    flush();
    expect(internals.markerLayer.places[0]!.box.x).toBeCloseTo(before.x + 40);
    store.cancelGesture();
    flush();
    expect(internals.markerLayer.places[0]!.box.x).toBeCloseTo(before.x);
    controller.destroy();
  });

  it('is not drawn for a hidden marking nor below the hide size', () => {
    const p = withMarkers();
    const tiny = {
      ...p,
      markings: p.markings.map((m) =>
        m.id === 'M1' ? { ...m, rect: { ...m.rect, width: 1, height: 1 } } : m,
      ),
    };
    const { controller, internals } = setup(tiny);
    expect(internals.markerLayer.size).toBe(0);
    controller.destroy();
  });

  it('is drawn at the border level (a small marking still shows the pill)', () => {
    const p = withMarkers();
    const small = {
      ...p,
      markings: p.markings.map((m) =>
        m.id === 'M1' ? { ...m, rect: { ...m.rect, width: 12, height: 12 } } : m,
      ),
    };
    const { controller, internals } = setup(small);
    expect(internals.markerLayer.size).toBe(1);
    controller.destroy();
  });

  it('sits above the arrival band and below the pins in the overlay layer', () => {
    const { controller, internals } = setup();
    const group = internals.markerLayer.node('M1')?.group.getParent();
    const inner = controller as unknown as {
      pinLayer: { layer: Konva.Container };
      arrivalLayer: { layer: Konva.Container };
    };
    expect(group).toBeDefined();
    expect(group!.zIndex()).toBeLessThan(inner.pinLayer.layer.zIndex());
    expect(group!.zIndex()).toBeGreaterThan(inner.arrivalLayer.layer.zIndex());
    controller.destroy();
  });

  it('pan and zoom do not recompute the marker data and keep one draw per frame', () => {
    const { controller, internals } = setup();
    const data = () =>
      (
        controller as unknown as { frame: { peek(): { layerMarkers: unknown } } }
      ).frame.peek().layerMarkers;
    const before = data();
    expect(before).not.toBeNull();
    rafCalls = 0;
    controller.zoomBy(1.2);
    expect(rafCalls).toBe(1);
    flush();
    expect(data()).toBe(before);
    expect(internals.markerLayer.size).toBe(1);
    controller.destroy();
  });
});
