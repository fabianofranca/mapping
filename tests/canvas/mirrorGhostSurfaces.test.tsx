import { cleanup, render } from '@testing-library/preact';
import { signal } from '@preact/signals';
import Konva from 'konva/lib/Core';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CanvasController } from '../../src/canvas/CanvasController';
import { PreviewHost } from '../../src/canvas/PreviewHost';
import { createCanvasViewState } from '../../src/canvas/viewState';
import {
  addBackgroundContainer,
  addComponentMarking,
  approximateMeasurer,
  createMirror,
  createPage,
  refPreviewProject,
  removeContainer,
  renameContainer,
  type Project,
} from '../../src/model';
import { createEditorDerived } from '../../src/store/derived';
import { createDisplayImages } from '../../src/store/displayImages';
import { setLocale } from '../../src/store/settings';
import { createEditorUi } from '../../src/store/ui';
import { markingPreviewPlan } from '../../src/ui/review/previewPlan';
import { EditorContext, type EditorContextValue } from '../../src/ui/EditorContext';
import { SPEC_ID, componentProject, testCatalog } from '../model/componentFixtures';
import { propose } from '../model/proposalFixtures';
import { openHarness } from '../store/proposalHarness';
import { componentSources, editorFor, installFakeCanvas } from './harness';
import { fakeQuick } from './quickReviewFixture';

// Mirror containers on the surfaces outside the main canvas (stage #5513): the faded layer of what
// leaves (Both), the read-only previews and the quick review ghost.

describe('mirrors on the ghosts and previews', () => {
  const frames: FrameRequestCallback[] = [];
  const flush = () => {
    while (frames.length > 0) for (const frame of frames.splice(0)) frame(0);
  };
  const catalog = testCatalog();

  beforeAll(() => {
    installFakeCanvas();
    // A laid out box: in a 1×1 one the zoom hides every title.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
    setLocale('en-US');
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
    cleanup();
    flush();
    localStorage.clear();
    document.body.replaceChildren();
  });

  function text(p: Project, id: string, containerId: string, y: number): Project {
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

  /** B1 "Home" (colored, no file) with the text T1. */
  const home = (): Project =>
    text(
      addBackgroundContainer(componentProject(), {
        id: 'B1',
        name: 'Home',
        width: 400,
        height: 600,
        background: '#123456',
        center: { x: 1500, y: 300 },
      }),
      'T1',
      'B1',
      20,
    );

  const titlesIn = (group: Konva.Container) =>
    group
      .find('Text')
      .map((n) => String(n.getAttr('text') ?? ''))
      .filter((text) => text !== '');
  const fillsIn = (group: Konva.Container) =>
    group.find('Rect').map((n) => String(n.getAttr('fill')));

  it('Both: a removed mirror is faded with its title and the original background', async () => {
    let base = createMirror(home(), 'B1', { id: 'MR' });
    base = renameContainer(createMirror(base, 'B1', { id: 'MN' }), 'MN', 'Tablet');
    const { session, review } = await openHarness({
      project: base,
      proposals: [propose(base, removeContainer(base, 'B1'))],
      files: {},
    });
    expect(review.open('P1').ok).toBe(true);
    const ui = createEditorUi();
    const derived = createEditorDerived(
      session.store,
      ui,
      review.derived.shownProject,
      componentSources(catalog),
    );
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 16000 });
    Object.defineProperty(container, 'clientHeight', { value: 2000 });
    document.body.append(container);
    const controller = new CanvasController({
      container,
      store: session.store,
      actions: session.actions,
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      ui,
      derived,
      view: createCanvasViewState(),
      review,
    });
    review.setView('both');
    flush();
    const { stage } = controller as unknown as { stage: Konva.Stage };
    const removed = stage.findOne('.review-removed-images') as Konva.Group;
    expect(titlesIn(removed)).toEqual(['Home', 'Mirror of Home', 'Tablet']);
    expect(fillsIn(removed)).toEqual(['#123456', '#123456', '#123456']);
    // The struck name of the review sits on the faded title, after the icon.
    const [faded, struck] = ['.review-removed-images', null].map((root) =>
      (root ? (stage.findOne(root) as Konva.Group) : stage)
        .find('Text')
        .filter((n) => n.getAttr('text') === 'Tablet'),
    );
    const label = struck!.find((n) => n !== faded![0])!;
    expect(label.getAbsolutePosition().x).toBeCloseTo(faded![0]!.getAbsolutePosition().x);
    controller.destroy();
  });

  /** Mounts the real preview over `source`, cut to `itemId` as the windows do. */
  async function preview(
    source: Project,
    itemId: string,
    proposed: Project | null = null,
  ) {
    const project = refPreviewProject(proposed ?? source, itemId);
    if (!project) throw new Error('cut');
    const value = {
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      review: {
        components: componentSources(catalog),
        derived: { preview: signal(proposed ? { project: proposed } : null) },
      },
      store: { committed: signal(source), project: signal(source) },
      session: {
        people: { list: signal([]), photoUrl: () => null, photoBlob: () => null },
      },
      ui: createEditorUi(),
    } as unknown as EditorContextValue;
    const before = new Set(Konva.stages);
    render(
      <EditorContext.Provider value={value}>
        <PreviewHost project={project} itemId={itemId} />
      </EditorContext.Provider>,
    );
    flush();
    const stage = await vi.waitFor(() => {
      flush();
      const found = Konva.stages.find((other) => !before.has(other));
      if (!found) throw new Error('no stage yet');
      return found;
    });
    const images = stage.getLayers()[0] as Konva.Layer;
    const mirrorShapes = () =>
      stage.find((n: Konva.Node) => n.name() === 'component-layer-mirror');
    /** How many times the node of `id` is painted by one redraw of the stage. */
    const painted = (id: string) => {
      const [node] = stage.find((n: Konva.Node) => n.getAttr('markingId') === id);
      if (!node) return 0;
      const spy = vi.spyOn(node as Konva.Group, 'drawScene');
      stage.draw();
      const calls = spy.mock.calls.length;
      spy.mockRestore();
      return calls;
    };
    return { stage, images, mirrorShapes, painted };
  }

  /** Home on the first page, its mirror MR (with MT of its own) on the second one. */
  const acrossPages = (): Project => {
    let p = createPage(home(), { id: 'P2', name: 'Second' });
    p = createMirror(p, 'B1', { id: 'MR', pageId: 'P2' });
    return text(p, 'MT', 'MR', 200);
  };

  it.each(['MR', 'MT'])(
    'reference preview of %s: the mirror shows the original from another page',
    async (itemId) => {
      const t = await preview(acrossPages(), itemId);
      expect(titlesIn(t.images)).toEqual(['Mirror of Home']);
      expect(fillsIn(t.images)).toContain('#123456');
      expect(t.mirrorShapes()).toHaveLength(1);
      expect(t.painted('T1')).toBe(1);
      expect(t.painted('MT')).toBe(1);
    },
  );

  it('review preview of a marking of an added mirror shows the original', async () => {
    const current = home();
    const proposed = text(createMirror(current, 'B1', { id: 'MR' }), 'MT', 'MR', 200);
    const plan = markingPreviewPlan(current, proposed, 'MT');
    expect(plan.kind).toBe('sides');
    const t = await preview(current, 'MT', proposed);
    expect(titlesIn(t.images)).toEqual(['Mirror of Home']);
    expect(t.painted('T1')).toBe(1);
  });

  it('a preview without mirrors gets no mirror drawing', async () => {
    const t = await preview(home(), 'T1');
    expect(t.mirrorShapes()).toHaveLength(0);
    expect(t.painted('T1')).toBe(1);
  });

  it('quick review: a marking added to the original is ghosted on its mirror too', () => {
    const base = createMirror(home(), 'B1', { id: 'MR' });
    const editor = editorFor(base, false, componentSources(catalog));
    const { quick } = fakeQuick(editor.store, propose(base, text(base, 'T2', 'B1', 300)));
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 4000 });
    Object.defineProperty(container, 'clientHeight', { value: 2000 });
    document.body.append(container);
    const controller = new CanvasController({
      container,
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      ...editor,
      quick,
    });
    flush();
    const { stage } = controller as unknown as { stage: Konva.Stage };
    const ghost = stage.findOne('.quick-ghost') as Konva.Group;
    expect(ghost.find('.component-layer-mirror')).toHaveLength(1);
    // The cached bitmap holds the mirror's area too (its shape has no size of its own).
    const mirror = base.containers.find((c) => c.id === 'MR')!;
    const cached = vi.spyOn(ghost, 'cache');
    controller.zoomTo(0.5);
    flush();
    const args = cached.mock.lastCall?.[0] as { x: number; width: number };
    expect(args.x + args.width).toBeGreaterThanOrEqual(
      mirror.placement.x + mirror.width * mirror.placement.scale,
    );
    controller.destroy();
  });
});
