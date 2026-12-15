import { act, cleanup, render, screen } from '@testing-library/preact';
import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_CATALOG,
  type ComponentCatalog,
  type Project,
  type Rect,
} from '../../src/model';
import type { PreviewOutline } from '../../src/canvas/PreviewController';
import { createDisplayImages } from '../../src/store/displayImages';
import { setLocale, locale } from '../../src/store/settings';
import { createEditorUi, type EditorUi } from '../../src/store/ui';
import { viewProject } from '../support/viewDrawingFixtures';
import { EditorContext, type EditorContextValue } from '../../src/ui/EditorContext';
import { PreviewHost } from '../../src/canvas/PreviewHost';
import { world } from '../model/refAnnotationFixtures';

// PreviewHost (stage #883, PG3): the drawings follow the catalog, the fonts epoch and the locale.

const controllers = vi.hoisted(() => ({
  update: vi.fn(),
  ctor: vi.fn(),
  destroy: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  fit: vi.fn(),
}));
vi.mock('../../src/canvas/PreviewController', () => ({
  PreviewController: class {
    constructor(options: unknown) {
      controllers.ctor(options);
    }
    update = controllers.update;
    destroy = controllers.destroy;
    zoomIn = controllers.zoomIn;
    zoomOut = controllers.zoomOut;
    fit = controllers.fit;
  },
}));

beforeEach(() => {
  locale.value = 'en-US';
  controllers.update.mockClear();
  controllers.ctor.mockClear();
  controllers.destroy.mockClear();
  controllers.zoomIn.mockClear();
  controllers.zoomOut.mockClear();
  controllers.fit.mockClear();
});
afterEach(cleanup);

function mount(
  extra: {
    frame?: Rect;
    outlines?: readonly PreviewOutline[];
    project?: Project;
    interactive?: boolean;
  } = {},
) {
  const catalog = signal<ComponentCatalog>(EMPTY_CATALOG);
  const fontsEpoch = signal(0);
  const ui: EditorUi = createEditorUi();
  const value = {
    display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
    review: { components: { catalog, fontsEpoch } },
    session: NO_SESSION,
    ui,
  } as unknown as EditorContextValue;
  const project: Project = extra.project ?? world();
  render(
    <EditorContext.Provider value={value}>
      <PreviewHost project={project} itemId="M1" {...extra} />
    </EditorContext.Provider>,
  );
  return { catalog, fontsEpoch, ui, project };
}

// The people store the host reads the mention chips' photos from: nobody has a photo here.
const NO_SESSION = {
  people: { list: signal([]), photoUrl: () => null, photoBlob: () => null },
};

describe('PreviewHost', () => {
  it('recomputes the drawings when the catalog changes after mount', () => {
    const { catalog } = mount();
    expect(controllers.ctor).toHaveBeenCalledTimes(1);
    const before = controllers.update.mock.calls.length;
    catalog.value = new Map();
    expect(controllers.update.mock.calls.length).toBeGreaterThan(before);
    expect(controllers.update.mock.lastCall?.[0]).toHaveProperty('drawings');
  });

  it('recomputes the drawings when the fonts epoch changes after mount', () => {
    const { fontsEpoch } = mount();
    const before = controllers.update.mock.calls.length;
    fontsEpoch.value = 1;
    expect(controllers.update.mock.calls.length).toBeGreaterThan(before);
  });

  it('recomputes the drawings when the UI locale changes', () => {
    mount();
    const before = controllers.update.mock.calls.length;
    setLocale('pt-BR');
    expect(controllers.update.mock.calls.length).toBeGreaterThan(before);
  });

  it("draws the person's view of the drawing mode: the controller gets the project with the view over it", () => {
    const { ui, project } = mount({ project: viewProject() });
    expect(controllers.ctor.mock.lastCall?.[0].project).toBe(project);
    act(() => {
      ui.viewDrawingMode.value = { mode: { theme: 'dark' }, lastAxis: 'theme' };
    });
    const sent = controllers.update.mock.lastCall?.[0].project as Project;
    expect(sent).not.toBe(project);
    expect(sent.drawingMode).toEqual({ theme: 'dark' });
    // Back to the project's own mode: the very same project again.
    act(() => {
      ui.viewDrawingMode.value = { mode: {}, lastAxis: 'theme' };
    });
    expect(controllers.update.mock.lastCall?.[0].project).toBe(project);
  });

  it('stops listening after unmount', () => {
    const { catalog } = mount();
    // Preact 11 runs the cleanup of passive effects after the paint; `act` flushes it.
    act(() => cleanup());
    const before = controllers.update.mock.calls.length;
    catalog.value = new Map();
    expect(controllers.update.mock.calls.length).toBe(before);
  });

  it('passes the frame and the outlines (stage #3206, RV6) to the controller', () => {
    const frame = { x: 0, y: 0, width: 100, height: 50 };
    const outlines: readonly PreviewOutline[] = [
      { rect: { x: 10, y: 10, width: 20, height: 20 }, kind: 'out' },
    ];
    mount({ frame, outlines });
    const options = controllers.ctor.mock.lastCall?.[0] as {
      frame?: Rect;
      outlines?: unknown;
    };
    expect(options.frame).toEqual(frame);
    expect(options.outlines).toEqual(outlines);
  });

  it('sends a new frame and new outlines through update', () => {
    const { rerender } = (() => {
      const catalog = signal<ComponentCatalog>(EMPTY_CATALOG);
      const value = {
        display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
        review: { components: { catalog, fontsEpoch: signal(0) } },
        session: NO_SESSION,
        ui: createEditorUi(),
      } as unknown as EditorContextValue;
      const project: Project = world();
      const view = (frame: Rect) => (
        <EditorContext.Provider value={value}>
          <PreviewHost project={project} itemId="M1" frame={frame} outlines={[]} />
        </EditorContext.Provider>
      );
      const first = render(view({ x: 0, y: 0, width: 10, height: 10 }));
      return { rerender: (frame: Rect) => first.rerender(view(frame)) };
    })();
    const next = { x: 5, y: 5, width: 40, height: 40 };
    rerender(next);
    expect(controllers.update.mock.lastCall?.[0]).toMatchObject({ frame: next });
  });

  it('clears the frame and the outlines when the next render has none', () => {
    const catalog = signal<ComponentCatalog>(EMPTY_CATALOG);
    const value = {
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      review: { components: { catalog, fontsEpoch: signal(0) } },
      session: NO_SESSION,
      ui: createEditorUi(),
    } as unknown as EditorContextValue;
    const project: Project = world();
    const view = (extra: { frame?: Rect; outlines?: readonly PreviewOutline[] }) => (
      <EditorContext.Provider value={value}>
        <PreviewHost project={project} itemId="M1" {...extra} />
      </EditorContext.Provider>
    );
    const first = render(
      view({
        frame: { x: 0, y: 0, width: 10, height: 10 },
        outlines: [{ rect: { x: 1, y: 1, width: 2, height: 2 }, kind: 'in' }],
      }),
    );
    first.rerender(view({}));
    expect(controllers.update.mock.lastCall?.[0]).toMatchObject({
      frame: null,
      outlines: [],
    });
  });

  describe('interactive (stage #5229, RV5, D26)', () => {
    it('is not interactive by default: no controls, and the controller is told so', () => {
      mount();
      expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
      expect(
        (controllers.ctor.mock.lastCall?.[0] as { interactive?: boolean }).interactive,
      ).toBeFalsy();
    });

    it('passes interactive to the controller and shows zoom out, zoom in and fit', () => {
      mount({ interactive: true });
      expect(
        (controllers.ctor.mock.lastCall?.[0] as { interactive?: boolean }).interactive,
      ).toBe(true);
      screen.getByRole('button', { name: 'Zoom in' }).click();
      screen.getByRole('button', { name: 'Zoom out' }).click();
      screen.getByRole('button', { name: 'Fit' }).click();
      expect(controllers.zoomIn).toHaveBeenCalledTimes(1);
      expect(controllers.zoomOut).toHaveBeenCalledTimes(1);
      expect(controllers.fit).toHaveBeenCalledTimes(1);
    });
  });
});
