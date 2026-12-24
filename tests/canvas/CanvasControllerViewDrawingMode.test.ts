import type Konva from 'konva/lib/Core';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { CanvasController } from '../../src/canvas/CanvasController';
import type { ImageRenderer } from '../../src/canvas/renderers/images';
import type { Frame } from '../../src/canvas/frame';
import {
  addBackgroundContainer,
  approximateMeasurer,
  createArrow,
  setContainerDrawingMode,
  type Project,
} from '../../src/model';
import { createDisplayImages } from '../../src/store/displayImages';
import { setShowComponentsOnPhotos } from '../../src/store/settings';
import { textMeasurer } from '../../src/store/textMeasure';
import {
  DARK,
  LIGHT,
  viewCatalog,
  viewProject,
  withText,
} from '../support/viewDrawingFixtures';
import { editorFor, componentSources, installFakeCanvas } from './harness';

// The person's view of the drawing mode (stage #4347, decisions 15 and 16): the canvas paints from
// `viewProject`; picking, the committed project, undo and saving never see it.
describe('CanvasController: the drawing mode the person sees', () => {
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
  beforeEach(() => setShowComponentsOnPhotos(false));
  afterEach(() => {
    textMeasurer.value = approximateMeasurer;
    vi.clearAllMocks();
    localStorage.clear();
  });

  const catalog = viewCatalog();

  /** Container B1 (token background `bg`, no file) and B2 (pinned to light) with a text each. */
  function screen(): Project {
    let p = viewProject();
    p = addBackgroundContainer(p, {
      id: 'B1',
      name: 'One',
      width: 400,
      height: 600,
      background: { $token: 'bg' },
      center: { x: 1500, y: 300 },
    });
    p = addBackgroundContainer(p, {
      id: 'B2',
      name: 'Two',
      width: 400,
      height: 600,
      background: { $token: 'bg' },
      center: { x: 2500, y: 300 },
    });
    p = setContainerDrawingMode(p, 'B2', { theme: 'light' });
    p = withText(p, catalog, 'T1', 'B1');
    p = withText(p, catalog, 'T2', 'B2');
    return p;
  }

  function setup() {
    const sources = componentSources(catalog);
    const editor = editorFor(screen(), false, sources);
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 380 });
    Object.defineProperty(container, 'clientHeight', { value: 700 });
    document.body.append(container);
    const display = createDisplayImages<ImageBitmap>(() => new Promise(() => undefined));
    const controller = new CanvasController({ container, display, ...editor });
    const internals = controller as unknown as {
      frame: { peek(): Frame };
      images: ImageRenderer;
      hitProject: { peek(): Project | null };
      drawnProject: { peek(): Project | null };
      stage: Konva.Stage;
    };
    flush();
    const fill = (id: string) => internals.images.node(id)?.placeholder.fill();
    const fillOf = (id: string) =>
      JSON.stringify(internals.frame.peek().drawings.get(id)?.root.fills[0]);
    return { ...editor, controller, internals, fill, fillOf };
  }

  it('with no choice of their own the canvas paints the light drawings and the first backgrounds', () => {
    const { controller, fill, fillOf, internals } = setup();
    expect(fillOf('T1')).toContain(LIGHT);
    expect(fill('B1')).toBe(LIGHT.toUpperCase());
    expect(internals.frame.peek().viewProject).toBe(internals.drawnProject.peek());
    controller.destroy();
  });

  it('a dark view repaints the drawing and the token background; a container pin keeps its entry', () => {
    const { controller, ui, fill, fillOf } = setup();
    ui.viewDrawingMode.value = { mode: { theme: 'dark' }, lastAxis: 'theme' };
    flush();
    expect(fillOf('T1')).toContain(DARK);
    expect(fill('B1')).toBe(DARK.toUpperCase());
    // B2 pins `theme: light`: it keeps its entry whatever the person picks.
    expect(fillOf('T2')).toContain(LIGHT);
    expect(fill('B2')).toBe(LIGHT.toUpperCase());
    ui.viewDrawingMode.value = { mode: {}, lastAxis: 'theme' };
    flush();
    expect(fillOf('T1')).toContain(LIGHT);
    expect(fill('B1')).toBe(LIGHT.toUpperCase());
    controller.destroy();
  });

  it('picking, the committed project and the history are untouched by a view change', () => {
    const { controller, ui, store, internals } = setup();
    const committed = store.committed.value;
    const drawn = internals.drawnProject.peek();
    const hit = internals.hitProject.peek();
    const canUndo = store.canUndo.value;
    const version = store.revision.value;
    ui.viewDrawingMode.value = { mode: { theme: 'dark' }, lastAxis: 'theme' };
    flush();
    expect(store.committed.value).toBe(committed);
    expect(internals.drawnProject.peek()).toBe(drawn);
    expect(internals.hitProject.peek()).toBe(hit);
    expect(store.canUndo.value).toBe(canUndo);
    expect(store.revision.value).toBe(version);
    expect(store.project.value).toBe(committed);
    controller.destroy();
  });

  it('pan and zoom recompute neither the view project nor the drawings', () => {
    const { controller, ui, view, internals } = setup();
    ui.viewDrawingMode.value = { mode: { theme: 'dark' }, lastAxis: 'theme' };
    flush();
    const before = internals.frame.peek();
    view.viewport.value = { x: 40, y: 30, scale: 2 };
    flush();
    const after = internals.frame.peek();
    expect(after.viewProject).toBe(before.viewProject);
    expect(after.drawings).toBe(before.drawings);
    controller.destroy();
  });

  // L23 of #5896: a token color of an arrow look is read in the mode the person sees, like the drawings.
  it('a dark view repaints the token-colored arrows and not the ones of a pinned container', () => {
    const { controller, ui, store, internals } = setup();
    let p = store.project.value as Project;
    p = withText(p, catalog, 'T3', 'B1');
    p = withText(p, catalog, 'T4', 'B2');
    p = createArrow(p, { id: 'R1', from: 'T1', to: 'T3' });
    p = createArrow(p, { id: 'R2', from: 'T2', to: 'T4' });
    p = {
      ...p,
      specializations: p.specializations.map((applied) => ({
        ...applied,
        spec: {
          ...applied.spec,
          layers: applied.spec.layers.map((layer) => ({
            ...layer,
            annotationTypes: layer.annotationTypes.map((type) =>
              type.id === 'text'
                ? { ...type, arrows: { color: { $token: 'bg' } } }
                : type,
            ),
          })),
        },
      })),
    };
    store.load(p);
    flush();
    const colors = () => internals.frame.peek().arrows.map((a) => a.look.color);
    expect(colors()).toEqual([LIGHT.toUpperCase(), LIGHT.toUpperCase()]);
    ui.viewDrawingMode.value = { mode: { theme: 'dark' }, lastAxis: 'theme' };
    flush();
    expect(colors()).toEqual([DARK.toUpperCase(), LIGHT.toUpperCase()]);
    ui.viewDrawingMode.value = { mode: {}, lastAxis: 'theme' };
    flush();
    expect(colors()).toEqual([LIGHT.toUpperCase(), LIGHT.toUpperCase()]);
    controller.destroy();
  });
});
