import { signal } from '@preact/signals';
import { render } from '@testing-library/preact';
import Konva from 'konva/lib/Core';
import { h } from 'preact';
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
import { MIRROR_PATHS } from '../../src/canvas/mirrorGlyph';
import type { Frame, InteractionState } from '../../src/canvas/frame';
import type { ImageRenderer } from '../../src/canvas/renderers/images';
import type { MarkingRenderer } from '../../src/canvas/renderers/markings';
import {
  addBackgroundContainer,
  addComponentMarking,
  addContainer,
  approximateMeasurer,
  createMirror,
  createPage,
  layoutTrees,
  type ComponentCatalog,
  setContainerPlacement,
  type Project,
} from '../../src/model';
import { createCanvasViewState } from '../../src/canvas/viewState';
import { createDisplayImages } from '../../src/store/displayImages';
import { setShowComponentsOnPhotos } from '../../src/store/settings';
import { textMeasurer } from '../../src/store/textMeasure';
import { SPEC_ID, componentProject, testCatalog } from '../model/componentFixtures';
import { addSized, libraryWith } from '../support/materializedSizeLibrary';
import {
  DARK,
  viewCatalog,
  viewProject,
  withText as withViewText,
} from '../support/viewDrawingFixtures';
import { createEditorDerived } from '../../src/store/derived';
import { createEditorUi } from '../../src/store/ui';
import { propose } from '../model/proposalFixtures';
import { openHarness } from '../store/proposalHarness';
import { componentSources, editorFor, installFakeCanvas } from './harness';
import { Icon } from '../../src/ui/icons';

// Mirror containers on the canvas (stage #5513): a mirror shows its original's image or background and
// component drawings live, with its own markings on top.
type Json = Record<string, unknown>;

/** A column that scrolls: its children run past the container's edge. */
const scrollColumn = (component: Json): Json => {
  const template = component.template as Json;
  const slot = (template.children as Json[])[0] as Json;
  return {
    ...component,
    sizing: { width: 300, height: 400 },
    template: {
      ...template,
      children: [
        { ...slot, layout: { type: 'column', gap: 0, padding: 0, scroll: true } },
      ],
    },
  };
};

describe('CanvasController: mirrors', () => {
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

  const catalog = testCatalog();

  function withText(p: Project, id: string, containerId: string, y: number): Project {
    return addComponentMarking(
      p,
      catalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId,
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
        rect: { x: 20, y, width: 100, height: 40 },
      },
      approximateMeasurer,
    );
  }

  /**
   * B1 (colored, no file) with T1 and its mirror MR, which has MT of its own; I1 (photo) with TP and
   * its mirror MP.
   */
  function screen(): Project {
    let p = addBackgroundContainer(componentProject(), {
      id: 'B1',
      name: null,
      width: 400,
      height: 600,
      background: '#123456',
      center: { x: 1500, y: 300 },
    });
    p = withText(p, 'T1', 'B1', 20);
    p = withText(p, 'TP', 'I1', 100);
    p = createMirror(p, 'B1', { id: 'MR' });
    p = createMirror(p, 'I1', { id: 'MP' });
    return withText(p, 'MT', 'MR', 200);
  }

  function setup(project: Project = screen(), used: ComponentCatalog = catalog) {
    const sources = componentSources(used);
    const editor = editorFor(project, false, sources);
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 4000 });
    Object.defineProperty(container, 'clientHeight', { value: 2000 });
    document.body.append(container);
    const bitmap = { width: 1000, height: 800 } as ImageBitmap;
    const display = {
      ...createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      ensure: vi.fn(),
      images: signal(
        new Map([['images/screen.png', { status: 'ready' as const, bitmap }]]),
      ),
    };
    const controller = new CanvasController({ container, display, ...editor });
    const internals = controller as unknown as {
      stage: Konva.Stage;
      frame: { peek(): Frame };
      images: ImageRenderer;
      markings: MarkingRenderer;
      state: InteractionState;
    };
    flush();
    const nodes = (id: string) =>
      internals.stage.find((n: Konva.Node) => n.getAttr('markingId') === id);
    const node = (id: string) => nodes(id)[0] as Konva.Group;
    const shapes = () =>
      internals.stage.find(
        (n: Konva.Node) => n.name() === 'component-layer-mirror',
      ) as Konva.Shape[];
    const shapeOf = (originalId: string) =>
      shapes().find((s) => s.getAttr('originalId') === originalId);
    /** How many times each marking's node is painted by one redraw of the stage. */
    const painted = (...ids: string[]) => {
      const spies = ids.map((id) => vi.spyOn(node(id), 'drawScene'));
      internals.stage.draw();
      const counts = spies.map((spy) => spy.mock.calls.length);
      for (const spy of spies) spy.mockRestore();
      return counts;
    };
    return {
      ...editor,
      controller,
      container,
      internals,
      nodes,
      node,
      shapes,
      shapeOf,
      painted,
      bitmap,
    };
  }

  const placementOf = (p: Project | null, id: string) => {
    const found = p?.containers.find((c) => c.id === id)?.placement;
    if (!found) throw new Error('fixture');
    return found;
  };

  it("shows the original's background color and image", () => {
    const { controller, internals, bitmap } = setup();
    expect(internals.images.node('MR')?.placeholder.fill()).toBe('#123456');
    const photo = internals.images.node('MP');
    expect(photo?.bitmap.visible()).toBe(true);
    expect(photo?.bitmap.image()).toBe(bitmap);
    controller.destroy();
  });

  it("repaints the original's drawings, below the mirror's own", () => {
    const { controller, node, shapeOf, painted, store } = setup();
    const shape = shapeOf('B1');
    expect(shape?.visible()).toBe(true);
    expect(shape?.position()).toEqual({
      x: placementOf(store.project.value, 'MR').x,
      y: placementOf(store.project.value, 'MR').y,
    });
    expect(painted('T1', 'MT')).toEqual([2, 1]);
    expect(shape?.zIndex()).toBeLessThan(node('MT').getParent()!.zIndex());
    controller.destroy();
  });

  it("does not repeat the original's outlines, names or pins", () => {
    const { controller, nodes, internals } = setup();
    expect(nodes('T1')).toHaveLength(1);
    expect(
      internals.frame
        .peek()
        .project?.markings.map((m) => m.id)
        .sort(),
    ).toEqual(['MT', 'T1', 'TP']);
    controller.destroy();
  });

  it('redraws the mirror in the same frame as an edit of the original', () => {
    const { controller, actions, node, painted } = setup();
    const before = node('T1');
    actions.setFieldValue('A_T1', ['label'], 'Changed');
    expect(frames).toHaveLength(1);
    flush();
    expect(node('T1')).not.toBe(before);
    expect(painted('T1')).toEqual([2]);
    controller.destroy();
  });

  it('a tap on the mirrored content selects the mirror', () => {
    const { controller, container, store, ui } = setup();
    const mirror = placementOf(store.project.value, 'MR');
    controller.zoomTo(1);
    controller.centerOnPoint({ x: mirror.x + 70, y: mirror.y + 40 });
    flush();
    for (const type of ['pointerdown', 'pointerup']) {
      container.dispatchEvent(
        new PointerEvent(type, { pointerId: 1, clientX: 2000, clientY: 1000 }),
      );
    }
    expect(ui.selection.value).toEqual({ kind: 'image', id: 'MR' });
    controller.destroy();
  });

  it('titles an unnamed mirror after its original', () => {
    const { controller, internals, actions } = setup();
    const title = (id: string) => internals.images.node(id)?.title.text();
    expect(title('MR')).toBe('Mirror of Container');
    expect(title('MP')).toBe('Mirror of images/screen.png');
    actions.renameContainer('B1', 'Home');
    flush();
    expect(title('MR')).toBe('Mirror of Home');
    actions.renameContainer('MR', 'Mine');
    flush();
    expect(title('MR')).toBe('Mine');
    controller.destroy();
  });

  it('a named mirror shows the mirror icon before its name, and only it does', () => {
    const { controller, internals, actions } = setup();
    const icon = (id: string) =>
      internals.images.node(id)?.group.findOne<Konva.Group>('.container-title-mirror');
    // Unnamed mirrors read "Mirror of …" instead; the originals have nothing.
    expect(icon('MR')?.visible() ?? false).toBe(false);
    actions.renameContainer('MR', 'Mine');
    actions.renameContainer('B1', 'Home');
    flush();
    const title = internals.images.node('MR')!.title;
    const mark = icon('MR')!;
    expect(mark.visible()).toBe(true);
    expect(mark.x()).toBe(0);
    expect(title.x()).toBeGreaterThan(0);
    expect(mark.find('Path').at(-1)?.getAttr('stroke')).toBe(title.fill());
    // The clickable name area holds the icon too.
    const rect = internals.images.titleRects().get('MR')!;
    expect(rect.x).toBe(internals.images.node('MR')!.group.x());
    expect(rect.width).toBeCloseTo(title.x() + title.getTextWidth());
    expect(icon('B1')).toBeUndefined();
    actions.renameContainer('MR', null);
    flush();
    expect(mark.visible()).toBe(false);
    expect(title.x()).toBe(0);
    controller.destroy();
  });

  it("draws the icon set's mirror glyph", () => {
    const { container } = render(h(Icon, { name: 'mirror' }));
    const paths = [...container.querySelectorAll('path')].map((n) => n.getAttribute('d'));
    expect(MIRROR_PATHS).toEqual(paths);
  });

  it('dragging the original or the mirror moves only the dragged one', () => {
    for (const [dragged, still] of [
      ['B1', 'MR'],
      ['MR', 'B1'],
    ] as const) {
      const { controller, store, internals, shapeOf, painted } = setup();
      controller.zoomTo(0.1);
      flush();
      const stillAt = internals.images.node(still)!.group.position();
      const from = placementOf(store.project.value, dragged);
      expect(store.beginGesture().ok).toBe(true);
      store.updateGesture((p) =>
        setContainerPlacement(p, dragged, { ...from, y: from.y - 2000 }),
      );
      flush();
      expect(internals.images.node(dragged)!.group.y()).toBe(from.y - 2000);
      expect(internals.images.node(still)!.group.position()).toEqual(stillAt);
      const overlay = internals.stage.getLayers().find((l) => l.name() === 'overlay');
      expect(shapeOf('B1')?.getLayer() === overlay).toBe(dragged === 'MR');
      expect(painted('T1')).toEqual([2]);
      store.cancelGesture();
      flush();
      controller.destroy();
    }
  });

  it('applies the view drawing mode and the drawing filters to the mirrored content', () => {
    const { controller, ui, shapeOf, painted } = setup();
    // A photo's drawings stay off unless asked for, on the photo and on its mirror alike.
    expect(shapeOf('I1')).toBeUndefined();
    setShowComponentsOnPhotos(true);
    flush();
    expect(shapeOf('I1')?.visible()).toBe(true);
    ui.canvasFilter.value = {
      ...ui.canvasFilter.value,
      hiddenDrawings: new Set([SPEC_ID]),
    };
    flush();
    expect(shapeOf('B1')?.visible() ?? false).toBe(false);
    ui.canvasFilter.value = { ...ui.canvasFilter.value, hiddenDrawings: new Set() };
    ui.viewDrawingMode.value = { mode: { theme: 'dark' }, lastAxis: 'theme' };
    flush();
    expect(painted('T1')).toEqual([2]);
    controller.destroy();
  });

  it("clips the mirrored content at the mirror's edge, as on the original", () => {
    setShowComponentsOnPhotos(true);
    const lib = libraryWith(
      { box: scrollColumn },
      { container: { width: 1000, height: 800 } },
    );
    let p = addSized(lib, lib.base, 'B', 'box', {
      x: 0,
      y: 0,
      width: 300,
      height: 400,
    });
    for (let i = 0; i < 12; i++) {
      p = addSized(
        lib,
        p,
        `K${i}`,
        'sized',
        { x: 0, y: 0, width: 100, height: 80 },
        { parentId: 'B', values: { w: 100, h: 80 } },
      );
    }
    p = layoutTrees(p, lib.catalog, approximateMeasurer).project;
    p = createMirror(p, 'I1', { id: 'MR' });
    const { controller, node, internals } = setup(p, lib.catalog);
    // K9 ends on the container's edge: its wrapper carries the edge clip.
    const clip = node('K9').clipFunc();
    expect(clip).toBeDefined();
    const spy = vi.fn(clip);
    node('K9').clipFunc(spy);
    internals.stage.draw();
    expect(spy).toHaveBeenCalledTimes(2);
    controller.destroy();
  });

  it('paints the mirrored background and drawings in the view drawing mode', () => {
    const views = viewCatalog();
    let p = addBackgroundContainer(viewProject(), {
      id: 'B1',
      name: 'One',
      width: 400,
      height: 600,
      background: { $token: 'bg' },
      center: { x: 1500, y: 300 },
    });
    p = createMirror(withViewText(p, views, 'T1', 'B1'), 'B1', { id: 'MR' });
    const { controller, ui, internals, node, painted } = setup(p, views);
    ui.viewDrawingMode.value = { mode: { theme: 'dark' }, lastAxis: 'theme' };
    flush();
    expect(internals.images.node('MR')?.placeholder.fill()).toBe(DARK.toUpperCase());
    expect(node('T1')).toBeDefined();
    expect(painted('T1')).toEqual([2]);
    controller.destroy();
  });

  it('loads the file of a proposed original that sits on another page (Proposed view)', async () => {
    const base = createPage(screen(), { id: 'P2', name: 'Second' });
    let after = addContainer(base, {
      id: 'PHOTO',
      file: 'images/new.png',
      width: 100,
      height: 100,
    });
    after = createMirror(after, 'PHOTO', { id: 'FAR', pageId: 'P2' });
    const { session, review } = await openHarness({
      project: base,
      proposals: [propose(base, after)],
      files: {},
    });
    expect(review.open('P1').ok).toBe(true);
    review.setView('after');
    const ui = createEditorUi();
    const derived = createEditorDerived(
      session.store,
      ui,
      review.derived.shownProject,
      componentSources(catalog),
    );
    const container = document.createElement('div');
    document.body.append(container);
    const display = createDisplayImages<ImageBitmap>(() => new Promise(() => undefined));
    const ensure = vi.spyOn(display, 'ensure');
    expect(session.page.open('P2')).toBe(true);
    const controller = new CanvasController({
      container,
      store: session.store,
      actions: session.actions,
      display,
      ui,
      derived,
      view: createCanvasViewState(),
      review,
      page: session.page,
    });
    flush();
    expect(ensure.mock.calls.map(([file]) => file).join()).toContain('new.png');
    controller.destroy();
  });

  it('shows an original that sits on another page', () => {
    let p = createPage(screen(), { id: 'P2', name: 'Second' });
    p = createMirror(p, 'B1', { id: 'FAR', pageId: 'P2' });
    const sources = componentSources(catalog);
    const editor = editorFor(p, false, sources);
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 4000 });
    Object.defineProperty(container, 'clientHeight', { value: 2000 });
    document.body.append(container);
    const display = createDisplayImages<ImageBitmap>(() => new Promise(() => undefined));
    const page = { id: signal('P2') };
    const controller = new CanvasController({
      container,
      display,
      ...editor,
      page: page as unknown as NonNullable<
        ConstructorParameters<typeof CanvasController>[0]['page']
      >,
    });
    flush();
    const internals = controller as unknown as {
      stage: Konva.Stage;
      frame: { peek(): Frame };
      images: ImageRenderer;
    };
    expect(internals.frame.peek().project?.containers.map((c) => c.id)).toEqual(['FAR']);
    expect(internals.images.node('FAR')?.placeholder.fill()).toBe('#123456');
    expect(internals.images.node('FAR')?.title.text()).toBe('Mirror of Container');
    const [shape] = internals.stage.find(
      (n: Konva.Node) => n.name() === 'component-layer-mirror',
    );
    expect(shape?.visible()).toBe(true);
    const [t1] = internals.stage.find(
      (n: Konva.Node) => n.getAttr('markingId') === 'T1',
    ) as Konva.Group[];
    const spy = vi.spyOn(t1!, 'drawScene');
    internals.stage.draw();
    expect(spy).toHaveBeenCalledTimes(1);
    controller.destroy();
  });

  it('a project without mirrors gets no mirror inputs', () => {
    const { controller, internals } = setup(componentProject());
    expect(internals.frame.peek().mirrors).toBeUndefined();
    expect(internals.frame.peek().originals).toBeUndefined();
    controller.destroy();
  });
});
