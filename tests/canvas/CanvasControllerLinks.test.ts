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
import { addComponentMarking, approximateMeasurer } from '../../src/model';
import { createDisplayImages } from '../../src/store/displayImages';
import { setShowComponentsOnPhotos } from '../../src/store/settings';
import { textMeasurer } from '../../src/store/textMeasure';
import { setEditing } from '../../src/store/ui';
import {
  COMPONENTS,
  SPEC_ID,
  componentProject,
  testCatalog,
} from '../model/componentFixtures';
import { componentSources, editorFor, installFakeCanvas } from './harness';

// RN4 (#4200, decision 12 of #4150): the links of a drawing in `CanvasController`: the cursor, the click without a
// drag on the selected marking, `data-drawing-links`. What the click opens is `openDrawingLink` (tests/components).

const LINKED = {
  ...COMPONENTS.text,
  formatVersion: 4,
  template: {
    type: 'frame',
    layout: { type: 'none' },
    children: [
      {
        type: 'frame',
        name: 'link',
        width: 40,
        height: 20,
        anchors: { left: 10, top: 5 },
        action: { open: { $field: 'label' } },
      },
    ],
  },
};
const catalog = testCatalog({ ...COMPONENTS, text: LINKED });
const HREF = 'https://example.com';

describe('CanvasController: drawing links', () => {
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
  beforeEach(() => setShowComponentsOnPhotos(true));
  afterEach(() => {
    textMeasurer.value = approximateMeasurer;
    localStorage.clear();
  });

  function setup(label = HREF) {
    const project = addComponentMarking(
      componentProject(),
      catalog,
      {
        markingId: 'T',
        annotationId: 'A_T',
        containerId: 'I1',
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
        rect: { x: 100, y: 200, width: 100, height: 40 },
        values: { label },
      },
      approximateMeasurer,
    );
    const editor = editorFor(project, false, componentSources(catalog));
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1200 });
    Object.defineProperty(container, 'clientHeight', { value: 900 });
    document.body.append(container);
    const onLink = vi.fn<(href: string) => void>();
    const controller = new CanvasController({
      container,
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      ...editor,
      onLink,
    });
    flush();
    /** Screen point of an image pixel of I1 (placement and viewport read from the project and the host). */
    const screenOf = (px: number, py: number) => {
      const placement = editor.store.project
        .peek()
        ?.containers.find((c) => c.id === 'I1')?.placement;
      const [vx, vy, vs] = (container.dataset.viewport ?? '0 0 1').split(' ').map(Number);
      if (!placement) throw new Error('no placement');
      return {
        x: (placement.x + px * placement.scale) * vs! + vx!,
        y: (placement.y + py * placement.scale) * vs! + vy!,
      };
    };
    const fire = (type: string, p: { x: number; y: number }) =>
      container.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          clientX: p.x,
          clientY: p.y,
          bubbles: true,
        }),
      );
    const click = (p: { x: number; y: number }) => {
      fire('pointerdown', p);
      fire('pointerup', p);
      flush();
    };
    return { ...editor, container, controller, onLink, screenOf, fire, click };
  }

  const LINK = { x: 130, y: 215 }; // the center of the 40×20 link box, in I1 pixels.

  it('publishes the number of link boxes of the selected marking', () => {
    const t = setup();
    expect(t.container.dataset.drawingLinks).toBe('0');
    t.ui.selection.value = { kind: 'marking', id: 'T' };
    flush();
    expect(t.container.dataset.drawingLinks).toBe('1');
    t.ui.selection.value = null;
    flush();
    expect(t.container.dataset.drawingLinks).toBe('0');
    t.controller.destroy();
  });

  it('a marking whose value is not a link has none', () => {
    const t = setup('plain text');
    t.ui.selection.value = { kind: 'marking', id: 'T' };
    flush();
    expect(t.container.dataset.drawingLinks).toBe('0');
    t.controller.destroy();
  });

  it('the first click selects the marking, the second opens the link', () => {
    const t = setup();
    const at = t.screenOf(LINK.x, LINK.y);
    t.click(at);
    expect(t.ui.selection.peek()).toEqual({ kind: 'marking', id: 'T' });
    expect(t.onLink).not.toHaveBeenCalled();
    t.click(at);
    expect(t.onLink).toHaveBeenCalledExactlyOnceWith(HREF);
    expect(t.ui.selection.peek()).toEqual({ kind: 'marking', id: 'T' });
    t.controller.destroy();
  });

  it('the cursor is a pointer over the link of the selected marking and only there', () => {
    const t = setup();
    const over = t.screenOf(LINK.x, LINK.y);
    t.fire('pointermove', over);
    expect(t.container.style.cursor).not.toBe('pointer');
    t.ui.selection.value = { kind: 'marking', id: 'T' };
    flush();
    t.fire('pointermove', over);
    expect(t.container.style.cursor).toBe('pointer');
    t.fire('pointermove', t.screenOf(190, 235)); // On the marking, off the link.
    expect(t.container.style.cursor).toBe('move');
    t.controller.destroy();
  });

  it('a drag from the link moves the marking and opens nothing', () => {
    const t = setup();
    t.ui.selection.value = { kind: 'marking', id: 'T' };
    flush();
    const from = t.screenOf(LINK.x, LINK.y);
    t.fire('pointerdown', from);
    t.fire('pointermove', { x: from.x + 40, y: from.y + 30 });
    t.fire('pointerup', { x: from.x + 40, y: from.y + 30 });
    flush();
    expect(t.onLink).not.toHaveBeenCalled();
    const moved = t.store.project.peek()?.markings.find((m) => m.id === 'T');
    expect(moved?.rect.x).not.toBe(100);
    t.controller.destroy();
  });

  it('works in View too', () => {
    const t = setup();
    t.ui.selection.value = { kind: 'marking', id: 'T' };
    setEditing(t.ui, false);
    flush();
    t.click(t.screenOf(LINK.x, LINK.y));
    expect(t.onLink).toHaveBeenCalledExactlyOnceWith(HREF);
    t.controller.destroy();
  });

  it('does not open in Draw mode', () => {
    const t = setup();
    t.ui.selection.value = { kind: 'marking', id: 'T' };
    t.ui.mode.value = 'draw';
    flush();
    t.click(t.screenOf(LINK.x, LINK.y));
    expect(t.onLink).not.toHaveBeenCalled();
    t.controller.destroy();
  });
});
