import { signal } from '@preact/signals';
import type Konva from 'konva/lib/Core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CanvasController, type PinPeople } from '../../src/canvas/CanvasController';
import type {
  ComponentLayerRenderer,
  LayerDrawing,
} from '../../src/canvas/components/componentLayer';
import { personPhotoKey } from '../../src/canvas/components/mentionAvatar';
import type { ComponentFile } from '../../src/model/components/componentFormat';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { createDisplayImages } from '../../src/store/displayImages';
import type { Person } from '../../src/model';
import { componentEditor, installFakeCanvas } from './harness';

// Stage #4537, C3: the mention chips of the canvas. `data-mention-chips` and `data-mention-photos` count
// them, a photo that arrives redraws only the drawing that cites that person, pan and zoom redraw nothing.

const pending: (() => void)[] = [];
vi.mock('../../src/storage/personPhoto', async (original) => ({
  ...(await original<typeof import('../../src/storage/personPhoto')>()),
  decodePersonPhoto: () =>
    new Promise<ImageBitmap>((resolve) => {
      pending.push(() =>
        resolve({ width: 256, height: 256, close: () => undefined } as ImageBitmap),
      );
    }),
}));

describe('CanvasController: mention chips', () => {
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

  const face = (person: string, photo: string) => ({
    initials: 'XX',
    color: 'blue',
    person,
    photo,
  });

  function noteDrawing(markingId: string, runs: readonly unknown[]): LayerDrawing {
    const file: ComponentFile = {
      format: 'mapping-component',
      formatVersion: 4,
      id: 'n',
      name: 'N',
      size: { width: 200, height: 40 },
      template: {
        type: 'frame',
        layout: { type: 'none' },
        children: [
          {
            type: 'text',
            name: 't',
            anchors: { left: 0, top: 0 },
            width: 200,
            height: 40,
            font: { size: 10, lineHeight: 12, family: 'Roboto' },
            color: '#111111',
            runs,
          },
        ],
      } as ComponentFile['template'],
    };
    const { root } = instantiate(
      file,
      {},
      { x: 0, y: 0, width: 200, height: 40 },
      { measure: approximateMeasurer },
    );
    return { markingId, containerId: 'B1', root };
  }

  function setup() {
    const photoUrls = signal<ReadonlyMap<string, string>>(new Map());
    const people: PinPeople = {
      list: signal<readonly Person[]>([
        { id: 'p-ana', name: 'Ana' },
        { id: 'p-bruno', name: 'Bruno' },
      ] as unknown as readonly Person[]),
      photoUrl: (id) => photoUrls.value.get(id) ?? null,
      photoBlob: (id) => (photoUrls.value.has(id) ? new Blob([id]) : null),
    };
    const editor = componentEditor();
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 380 });
    Object.defineProperty(container, 'clientHeight', { value: 700 });
    document.body.append(container);
    const display = createDisplayImages<ImageBitmap>(() => new Promise(() => undefined));
    const controller = new CanvasController({ container, display, ...editor, people });
    const internals = controller as unknown as {
      stage: Konva.Stage;
      componentLayer: ComponentLayerRenderer;
      placements: ReadonlyMap<string, { x: number; y: number; scale: number }>;
      requestRender(): void;
    };
    flush();
    const drawings = new Map([
      [
        'm1',
        noteDrawing('m1', [
          { text: 'Ana', mention: face('p-ana', 'ana.webp') },
          { text: ' and ' },
          { text: 'Bruno', mention: face('p-bruno', '') },
        ]),
      ],
      ['m2', noteDrawing('m2', [{ text: 'no mention' }])],
    ]);
    internals.componentLayer.render(drawings, () => true, internals.placements as never);
    internals.requestRender();
    flush();
    const setPhoto = (id: string): void => {
      photoUrls.value = new Map([...photoUrls.value, [id, `blob:${id}`]]);
    };
    const attr = (name: string) => container.getAttribute(`data-${name}`);
    return { controller, internals, setPhoto, attr };
  }

  it('publishes data-mention-chips and data-mention-photos', async () => {
    const { controller, internals, setPhoto, attr } = setup();
    expect(attr('mention-chips')).toBe('2');
    expect(attr('mention-photos')).toBe('0');
    setPhoto('p-ana');
    // The photo shows after the decode: the first draw after the change starts it, the arrival redraws.
    const key = personPhotoKey('p-ana');
    const refresh = vi.spyOn(internals.componentLayer, 'refreshPackageImages');
    internals.requestRender();
    flush();
    for (const done of pending.splice(0)) done();
    await new Promise((r) => setTimeout(r, 0));
    flush();
    expect(attr('mention-photos')).toBe('1');
    expect(attr('mention-chips')).toBe('2');
    expect(refresh.mock.calls.some(([keys]) => keys !== null && keys.has(key))).toBe(
      true,
    );
    controller.destroy();
  });

  it('a photo that arrives redraws only the drawing that cites that person', async () => {
    const { controller, internals, setPhoto } = setup();
    setPhoto('p-ana');
    // Ask for the photo (it starts decoding) with the drawing that cites her.
    internals.requestRender();
    flush();
    const redo = vi.spyOn(
      internals.componentLayer as unknown as { redo(entry: unknown): unknown },
      'redo',
    );
    for (const done of pending.splice(0)) done();
    await new Promise((r) => setTimeout(r, 0));
    flush();
    expect(redo).toHaveBeenCalledTimes(1);
    const entry = redo.mock.calls[0]?.[0] as { drawing: LayerDrawing };
    expect(entry.drawing.markingId).toBe('m1');
    controller.destroy();
  });

  it('pan and zoom do not redraw a drawing', () => {
    const { controller, internals } = setup();
    const redo = vi.spyOn(
      internals.componentLayer as unknown as { redo(entry: unknown): unknown },
      'redo',
    );
    const refresh = vi.spyOn(internals.componentLayer, 'refreshPackageImages');
    controller.zoomBy(1.5);
    flush();
    controller.zoomBy(0.8);
    internals.requestRender();
    flush();
    expect(redo).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    controller.destroy();
  });
});
