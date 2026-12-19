import type Konva from 'konva/lib/Core';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CanvasController } from '../../src/canvas/CanvasController';
import type { Frame, InteractionState } from '../../src/canvas/frame';
import type { ArrowRenderer } from '../../src/canvas/renderers/arrows';
import type { ImageRenderer } from '../../src/canvas/renderers/images';
import type { MarkingRenderer } from '../../src/canvas/renderers/markings';
import type { OverlayRenderer } from '../../src/canvas/renderers/overlay';
import { approximateMeasurer, renameMarking } from '../../src/model';
import { createDisplayImages } from '../../src/store/displayImages';
import { setShowComponentsOnPhotos } from '../../src/store/settings';
import { textMeasurer } from '../../src/store/textMeasure';
import { toggleDrawings } from '../../src/store/canvasFilter';
import { withArrow } from '../model/arrowFixtures';
import {
  VIEW_SPEC_ID,
  viewCatalog,
  viewLayerIds,
  viewProject,
} from '../store/viewModeFixtures';
import {
  componentSources,
  editorFor,
  installFakeCanvas,
  setFilter,
  setOnlyScreens,
} from './harness';

// The canvas filter in CanvasController (stage #3181, decision 18): what each item turns on and off,
// identically in View and in Edit; the selection, the hover and the indicators show in both, and what
// the filter does not make the canvas recompute.
describe.each([
  ['Edit', true],
  ['View', false],
])('CanvasController: canvas filter in %s', (_name, editing) => {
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
    setShowComponentsOnPhotos(false);
    localStorage.clear();
  });

  // The marking P has a name: the name only gets a node when it shows (parts on demand).
  function setup(
    project = renameMarking(withArrow(viewProject(), 'R1', 'TA', 'P'), 'P', 'Door'),
  ) {
    const sources = componentSources(viewCatalog());
    const editor = editorFor(project, false, sources, false, editing);
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 380 });
    Object.defineProperty(container, 'clientHeight', { value: 700 });
    document.body.append(container);
    const controller = new CanvasController({
      container,
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      ...editor,
    });
    const internals = controller as unknown as {
      stage: Konva.Stage;
      state: InteractionState;
      markings: MarkingRenderer;
      images: ImageRenderer;
      arrows: ArrowRenderer;
      overlay: OverlayRenderer;
      frame: { peek(): Frame };
    };
    flush();
    const ids = viewLayerIds(project);
    const drawing = (id: string) =>
      internals.stage
        .getLayers()[1]
        ?.find((n: Konva.Node) => n.getAttr('markingId') === id)[0];
    const marking = (id: string) => internals.markings.node(id);
    const image = (id: string) => internals.images.node(id);
    return {
      ...editor,
      container,
      controller,
      internals,
      ids,
      drawing,
      marking,
      image,
    };
  }

  it('Markings off: the outline and the name go at rest, the selected and the hovered marking keep it', () => {
    const { controller, ui, internals, marking } = setup();
    expect(marking('P')?.border.visible()).toBe(true);
    setFilter(ui, { markings: false });
    flush();
    // Outline and name go together: nothing of the marking at rest.
    expect(marking('P')?.group.visible()).toBe(false);
    ui.selection.value = { kind: 'marking', id: 'P' };
    flush();
    expect(marking('P')?.border.visible()).toBe(true);
    expect(marking('P')?.border.stroke()).toBe(internals.frame.peek().tokens.select);
    ui.selection.value = null;
    internals.state.hoverMarking.value = 'P';
    flush();
    expect(marking('P')?.border.visible()).toBe(true);
    internals.state.hoverMarking.value = null;
    flush();
    expect(marking('P')?.group.visible()).toBe(false);
    controller.destroy();
  });

  it('every item unchecked leaves an empty canvas; each item brings back only its part', () => {
    const { controller, ui, container, marking, image } = setup();
    const none = {
      containers: false,
      markings: false,
      arrows: false,
      comments: false,
      notices: false,
    };
    setFilter(ui, none);
    flush();
    expect(image('I1')?.title.visible()).toBe(false);
    expect(image('I1')?.placeholder.visible()).toBe(false);
    expect(marking('P')?.group.visible() ?? false).toBe(false);
    expect(container.dataset.arrows).toBe('0');
    expect(container.dataset.pins).toBe('0');
    setFilter(ui, { arrows: true });
    flush();
    expect(container.dataset.arrows).toBe('1');
    expect(marking('P')?.group.visible() ?? false).toBe(false);
    expect(image('I1')?.title.visible()).toBe(false);
    setFilter(ui, { containers: true });
    flush();
    expect(image('I1')?.title.visible()).toBe(true);
    expect(marking('P')?.group.visible() ?? false).toBe(false);
    controller.destroy();
  });

  it('Markings off: the marking is not drawn at rest, but the selected and the hovered one are', () => {
    const { controller, ui, internals, marking } = setup();
    setFilter(ui, { markings: false });
    flush();
    expect(marking('P')?.group.visible()).toBe(false);
    expect(marking('TA')?.group.visible()).toBe(false);
    ui.selection.value = { kind: 'marking', id: 'P' };
    flush();
    expect(marking('P')?.group.visible()).toBe(true);
    expect(marking('P')?.border.visible()).toBe(true);
    ui.selection.value = null;
    internals.state.hoverMarking.value = 'TA';
    flush();
    expect(marking('TA')?.group.visible()).toBe(true);
    expect(marking('TA')?.border.visible()).toBe(true);
    internals.state.hoverMarking.value = null;
    flush();
    expect(marking('TA')?.group.visible()).toBe(false);
    controller.destroy();
  });

  it('the selection stays visible with the filter off: border and name tag; the handles only in Edit', () => {
    const { controller, ui, internals, marking } = setup();
    setOnlyScreens(ui, true);
    ui.selection.value = { kind: 'marking', id: 'P' };
    flush();
    expect(marking('P')?.border.visible()).toBe(true);
    expect(internals.overlay.nameTag.visible()).toBe(true);
    expect(internals.overlay.handles.get('nw')?.visible() ?? false).toBe(editing);
    controller.destroy();
  });

  it('the hover and the indicators show: the hovered marking has a border and the incomplete one its alert', () => {
    const { controller, internals, marking, store, ui } = setup();
    internals.state.hoverMarking.value = 'TA';
    flush();
    expect(marking('TA')?.border.visible()).toBe(true);
    // Indicators: the incomplete alert and the "to review" badge are drawn in both modes.
    store.load(
      {
        ...store.project.peek()!,
        markings: store.project
          .peek()!
          .markings.map((m) => (m.id === 'P' ? { ...m, needsReview: true } : m)),
      },
      { readOnly: false },
    );
    flush();
    expect(marking('P')?.badge?.visible() ?? false).toBe(true);
    expect(ui.selection.peek()).toBeNull();
    controller.destroy();
  });

  it('the draft shows in both modes', () => {
    const { controller, internals } = setup();
    internals.state.draft.value = {
      containerId: 'B1',
      rect: { x: 0, y: 0, width: 10, height: 10 },
    };
    flush();
    expect(internals.overlay.draftRect.visible()).toBe(true);
    controller.destroy();
  });

  it('Containers: the name above and the outline of the container without a file; the background stays', () => {
    const { controller, ui, image } = setup();
    expect(image('B1')?.title.visible()).toBe(true);
    expect(image('B1')?.placeholder.stroke()).toBeTruthy();
    expect(image('B1')?.placeholder.fill()).toBe('#FFFFFF');
    setFilter(ui, { containers: false });
    flush();
    expect(image('B1')?.title.visible()).toBe(false);
    expect(image('B1')?.placeholder.visible()).toBe(true);
    expect(image('B1')?.placeholder.fill()).toBe('#FFFFFF');
    expect(image('B1')?.placeholder.strokeEnabled()).toBe(false);
    // The photo name also follows Containers.
    expect(image('I1')?.title.visible()).toBe(false);
    setFilter(ui, { containers: true });
    flush();
    expect(image('B1')?.placeholder.strokeEnabled()).toBe(true);
    expect(image('I1')?.title.visible()).toBe(true);
    controller.destroy();
  });

  it('Containers off: the whole container goes (photo, name; the background keeps no outline)', () => {
    const { controller, ui, image } = setup();
    // Without a ready bitmap the placeholder appears.
    expect(image('I1')?.placeholder.visible()).toBe(true);
    setFilter(ui, { containers: false });
    flush();
    expect(image('I1')?.bitmap.visible()).toBe(false);
    expect(image('I1')?.placeholder.visible()).toBe(false);
    expect(image('I1')?.title.visible()).toBe(false);
    // The whole container goes: the one without a file keeps its background but loses its outline and name.
    expect(image('B1')?.title.visible()).toBe(false);
    controller.destroy();
  });

  it('the marking with a drawing stays without a header, and the border only comes if the drawing disappeared', () => {
    const { controller, ui, marking } = setup();
    flush();
    expect(marking('TA')?.border.visible()).toBe(false);
    expect(marking('TA')?.text?.group.visible() ?? false).toBe(false);
    toggleDrawings(ui, VIEW_SPEC_ID);
    flush();
    expect(marking('TA')?.border.visible()).toBe(true);
    controller.destroy();
  });

  it('Arrows: turn the arrows on and off; the host attribute follows the filter', () => {
    const { controller, ui, container } = setup();
    expect(container.dataset.arrows).toBe('1');
    setFilter(ui, { arrows: false });
    flush();
    expect(container.dataset.arrows).toBe('0');
    setFilter(ui, { arrows: true });
    flush();
    expect(container.dataset.arrows).toBe('1');
    controller.destroy();
  });

  it('Outline and names off with Arrows on: the arrows appear and the markings do not', () => {
    const { controller, ui, container, marking } = setup();
    setFilter(ui, { markings: false, arrows: true });
    flush();
    expect(marking('TA')?.group.visible()).toBe(false);
    expect(marking('P')?.group.visible()).toBe(false);
    expect(container.dataset.arrows).toBe('1');
    controller.destroy();
  });

  it('the Arrows filter alone turns the arrows off', () => {
    const { controller, ui, container } = setup();
    flush();
    expect(container.dataset.arrows).toBeDefined();
    setFilter(ui, { arrows: false });
    flush();
    expect(container.dataset.arrows).toBe('0');
    controller.destroy();
  });

  it('a specialization with the drawings unchecked: its drawings disappear', () => {
    const { controller, ui, drawing, container } = setup();
    expect(drawing('TA')).toBeDefined();
    expect(drawing('TB')).toBeDefined();
    toggleDrawings(ui, VIEW_SPEC_ID);
    flush();
    expect(drawing('TA')).toBeUndefined();
    expect(drawing('TB')).toBeUndefined();
    expect(container.dataset.components).toBe('0');
    toggleDrawings(ui, VIEW_SPEC_ID);
    flush();
    expect(drawing('TA')).toBeDefined();
    controller.destroy();
  });

  it('Screens only (outline, names and arrows off): no marking nor arrow at rest, the screens stay', () => {
    const { controller, ui, marking, container, drawing, image } = setup();
    controller.zoomTo(1);
    controller.centerOnPoint({ x: 1600, y: 300 });
    setOnlyScreens(ui, true);
    flush();
    expect(marking('P')?.group.visible()).toBe(false);
    expect(marking('TA')?.group.visible()).toBe(false);
    expect(container.dataset.arrows).toBe('0');
    expect(drawing('TA')).toBeDefined();
    expect(image('B1')?.title.visible()).toBe(true);
    setOnlyScreens(ui, false);
    flush();
    expect(marking('P')?.border.visible()).toBe(true);
    expect(marking('P')?.text?.group.visible()).toBe(true);
    expect(container.dataset.arrows).toBe('1');
    controller.destroy();
  });

  it('changing the filter does not redo the drawings nor the images; pan and zoom, nothing of the filter', () => {
    const { controller, ui, derived, store, internals } = setup();
    const scenes = derived.drawingsOf(store.project.value);
    const imagesRender = vi.spyOn(internals.images, 'render');
    const arrowsRender = vi.spyOn(internals.arrows, 'render');
    // Pan and zoom: the images only redo with the scale; the arrows too (the thickness is screen based).
    controller.zoomBy(1.2);
    flush();
    imagesRender.mockClear();
    arrowsRender.mockClear();
    controller.centerOnPoint({ x: 900, y: 400 });
    flush();
    expect(imagesRender).not.toHaveBeenCalled();
    expect(arrowsRender).not.toHaveBeenCalled();
    // Another choice: the drawings are the same objects.
    setFilter(ui, { markings: false });
    flush();
    expect(derived.drawingsOf(store.project.value)).toBe(scenes);
    controller.destroy();
  });

  it('unchecking a specialization keeps the same filter frame object (images, markings and arrows are not redone)', () => {
    const { controller, ui, internals } = setup();
    const filter = internals.frame.peek().filter;
    expect(filter).toEqual({
      containers: true,
      markings: true,
      arrows: true,
      notices: true,
    });
    toggleDrawings(ui, VIEW_SPEC_ID);
    flush();
    expect(internals.frame.peek().filter).toBe(filter);
    setFilter(ui, { markings: false });
    flush();
    expect(internals.frame.peek().filter).not.toBe(filter);
    expect(internals.frame.peek().filter.markings).toBe(false);
    controller.destroy();
  });
});
