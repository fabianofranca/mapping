// The drawn export (stage #4056, decisions 5, 9 and 10): the region of a space on an off-screen stage. There is no
// canvas in jsdom, so `toBlob` is faked (it sees the stage at the moment of the read), as exampleImages.test.ts does.
import Konva from 'konva';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installFakeCanvas } from '../harness';
import type { LayerDrawing } from '../../../src/canvas/components/componentLayer';
import {
  type DrawnExportRequest,
  IMAGE_WAIT_MS,
  renderDrawnExport,
} from '../../../src/canvas/components/drawnExport';
import {
  clearEmbeddedImages,
  loadEmbeddedImage,
} from '../../../src/canvas/components/imageLoader';
import type {
  PackageImageResult,
  RemoteImageResult,
} from '../../../src/canvas/components/renderScene';
import { type FrameNode, baseNode, translate } from '../../../src/model/components/scene';

beforeAll(() => installFakeCanvas());
/** The `toBlob` spies of the test: restored one by one (`restoreAllMocks` would also undo the fake canvas). */
const reads: Array<{ mockRestore(): void }> = [];
afterEach(() => {
  for (const read of reads.splice(0)) read.mockRestore();
  vi.useRealTimers();
});

/** Spies on the stage's `toBlob` for this test only. */
function spyRead() {
  const spy = vi.spyOn(Konva.Stage.prototype, 'toBlob');
  reads.push(spy);
  return spy;
}

const PNG = new Blob(['png'], { type: 'image/png' });
const URL_A = 'https://cdn.example.com/a.png';

function drawing(
  markingId: string,
  containerId: string | null,
  x: number,
  extra: Partial<LayerDrawing> = {},
  fills: FrameNode['fills'] = [{ type: 'solid', color: '#336699' }],
): LayerDrawing {
  const root: FrameNode = {
    ...baseNode({
      id: markingId,
      name: markingId,
      width: 40,
      height: 20,
      transform: translate(x, 10),
    }),
    type: 'frame',
    clip: false,
    cornerRadius: 0,
    fills,
    children: [],
  };
  return { markingId, containerId, root, ...extra };
}

const imageDrawing = (id: string): LayerDrawing =>
  drawing(id, 'c1', 0, {}, [{ type: 'image', url: URL_A, fit: 'fill' } as never]);

const map = (...list: LayerDrawing[]) => new Map(list.map((d) => [d.markingId, d]));

interface Seen {
  width: number;
  height: number;
  pixelRatio: number | undefined;
  mimeType: string | undefined;
  /** The layers in order, each with its position and what it holds. */
  layers: Array<{ x: number; y: number; types: string[] }>;
  /** The markings mounted in the drawing layer. */
  mounted: string[];
  /** How many `Konva.Image` the stage holds (a placeholder has none). */
  images: number;
  /** How many of them have no pixels yet (an embedded image still decoding). */
  emptyImages: number;
}

/** Fakes the read: records what the stage looked like and returns a PNG. */
function fakeRead(): { seen: () => Seen; stages: Konva.Stage[] } {
  let seen: Seen | undefined;
  const stages: Konva.Stage[] = [];
  spyRead().mockImplementation(function (
    this: Konva.Stage,
    config?: { pixelRatio?: number; mimeType?: string },
  ) {
    stages.push(this);
    seen = {
      width: this.width(),
      height: this.height(),
      pixelRatio: config?.pixelRatio,
      mimeType: config?.mimeType,
      layers: this.getLayers().map((layer) => ({
        x: layer.x(),
        y: layer.y(),
        types: layer.getChildren().map((child) => child.getClassName()),
      })),
      mounted: this.getLayers()
        .flatMap((layer) => layer.find('Group') as Konva.Group[])
        .map((g) => g.getAttr('markingId') as string | undefined)
        .filter((id): id is string => id !== undefined),
      images: (this.find('Image') as Konva.Image[]).length,
      emptyImages: (this.find('Image') as Konva.Image[]).filter((n) => !n.image()).length,
    };
    return Promise.resolve(PNG);
  } as never);
  return {
    seen: () => seen!,
    stages,
  };
}

function request(over: Partial<DrawnExportRequest> = {}): DrawnExportRequest {
  return {
    region: { x: 30, y: 5, width: 100, height: 60 },
    background: { kind: 'color', color: '#ffffff' },
    drawings: map(drawing('a', 'c1', 40)),
    spaceId: 'c1',
    ...over,
  };
}

describe('renderDrawnExport', () => {
  it('reads the region at pixelRatio 1, as a PNG, on a stage of the region size', async () => {
    const read = fakeRead();
    const result = await renderDrawnExport(request());
    expect(result.blob).toBe(PNG);
    expect(result.leftOut).toBe(false);
    expect(read.seen()).toMatchObject({
      width: 100,
      height: 60,
      pixelRatio: 1,
      mimeType: 'image/png',
    });
    // The layers move by -region, so the region's corner is the PNG's.
    for (const layer of read.seen().layers)
      expect(layer).toMatchObject({ x: -30, y: -5 });
  });

  it('the background layer is below the drawings: a color rect over the region', async () => {
    const read = fakeRead();
    await renderDrawnExport(request());
    const [below, above] = read.seen().layers;
    expect(read.seen().layers).toHaveLength(2);
    expect(below!.types).toEqual(['Rect']);
    expect(above!.types).toEqual(['Group']);
    expect(read.seen().mounted).toContain('a');
  });

  it('the file background is decoded and placed at the space origin, below the drawings', async () => {
    const read = fakeRead();
    const bitmap = { width: 300, height: 200, close: vi.fn() } as unknown as ImageBitmap;
    const decode = vi.fn(() => Promise.resolve(bitmap));
    const file = new Blob(['x']);
    await renderDrawnExport(
      request({ background: { kind: 'file', data: file }, decode }),
    );
    expect(decode).toHaveBeenCalledWith(file);
    expect(read.seen().layers[0]!.types).toEqual(['Image']);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it('with no background the drawings sit on a transparent stage', async () => {
    const read = fakeRead();
    await renderDrawnExport(request({ background: null }));
    expect(read.seen().layers[0]!.types).toEqual([]);
    expect(read.seen().mounted).toContain('a');
  });

  it('a drawing outside the region is not mounted, and a hidden one is not drawn', async () => {
    const read = fakeRead();
    await renderDrawnExport(
      request({
        drawings: map(
          drawing('near', 'c1', 40),
          drawing('far', 'c1', 5000),
          drawing('hidden', 'c1', 50, { hidden: true }),
        ),
      }),
    );
    expect(read.seen().mounted).toEqual(['near']);
  });

  it("a mirror composes the original's drawings below its own (stage #5513)", async () => {
    const read = fakeRead();
    await renderDrawnExport(
      request({
        spaceId: 'mr',
        mirrorOf: 'c1',
        drawings: map(
          drawing('original', 'c1', 40),
          drawing('note', 'c1', 60),
          drawing('own', 'mr', 80),
          drawing('other', 'c2', 40),
        ),
        floating: new Set(['note']),
      }),
    );
    const above = read.seen().layers[1]!;
    // The shape that repaints the original, then the groups: the original's (hidden) and the mirror's.
    expect(above.types).toEqual(['Shape', 'Group', 'Group']);
    expect(read.seen().mounted.sort()).toEqual(['original', 'own']);
  });

  it('draws only the exported space and leaves the floating markings out', async () => {
    const read = fakeRead();
    await renderDrawnExport(
      request({
        drawings: map(
          drawing('mine', 'c1', 40),
          drawing('other', 'c2', 40),
          drawing('canvas', null, 40),
          drawing('note', 'c1', 60),
        ),
        floating: new Set(['note']),
      }),
    );
    expect(read.seen().mounted).toEqual(['mine']);
  });

  it('on the canvas (null space) draws the canvas markings and no container', async () => {
    const read = fakeRead();
    await renderDrawnExport(
      request({
        spaceId: null,
        background: null,
        drawings: map(drawing('canvas', null, 40), drawing('inside', 'c1', 40)),
      }),
    );
    expect(read.seen().mounted).toEqual(['canvas']);
  });

  it('destroys the stage after the read and when the read fails', async () => {
    const before = Konva.stages.length;
    fakeRead();
    await renderDrawnExport(request());
    expect(Konva.stages.length).toBe(before);
    spyRead().mockRejectedValue(new Error('boom'));
    await expect(renderDrawnExport(request())).rejects.toThrow('boom');
    expect(Konva.stages.length).toBe(before);
  });

  it('destroys the stage and closes the bitmap when the PNG cannot be encoded', async () => {
    const before = Konva.stages.length;
    spyRead().mockResolvedValue(null as never);
    const bitmap = { width: 10, height: 10, close: vi.fn() } as unknown as ImageBitmap;
    await expect(
      renderDrawnExport(
        request({
          background: { kind: 'file', data: new Blob(['x']) },
          decode: () => Promise.resolve(bitmap),
        }),
      ),
    ).rejects.toThrow();
    expect(Konva.stages.length).toBe(before);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it('destroys the stage when decoding the file fails', async () => {
    const before = Konva.stages.length;
    fakeRead();
    await expect(
      renderDrawnExport(
        request({
          background: { kind: 'file', data: new Blob(['x']) },
          decode: () => Promise.reject(new Error('bad file')),
        }),
      ),
    ).rejects.toThrow('bad file');
    expect(Konva.stages.length).toBe(before);
  });
});

describe('renderDrawnExport: images (decision 10)', () => {
  const bitmap = { width: 8, height: 4 } as unknown as CanvasImageSource;
  const loadedView: RemoteImageResult = {
    state: 'loaded',
    image: bitmap,
    width: 8,
    height: 4,
  };

  it('an image that is already loaded is drawn and nothing is left out', async () => {
    const read = fakeRead();
    const remoteImage = vi.fn(() => loadedView);
    const result = await renderDrawnExport(
      request({ drawings: map(imageDrawing('p')), remoteImage }),
    );
    expect(result.leftOut).toBe(false);
    expect(remoteImage).toHaveBeenCalledWith(URL_A);
    expect(read.seen().mounted).toEqual(['p']);
    expect(read.seen().images).toBe(1);
  });

  it('an `opaque` image is the placeholder (pixelSafe) and is left out', async () => {
    const read = fakeRead();
    const opaque: RemoteImageResult = { ...loadedView, state: 'opaque' } as never;
    const result = await renderDrawnExport(
      request({ drawings: map(imageDrawing('p')), remoteImage: () => opaque }),
    );
    expect(result.leftOut).toBe(true);
    expect(read.seen().images).toBe(0);
  });

  it('an image that never loads ends the wait at 10 s, with `leftOut`', async () => {
    vi.useFakeTimers();
    fakeRead();
    const remoteImage = vi.fn((): RemoteImageResult => 'loading');
    const done = vi.fn();
    const pending = renderDrawnExport(
      request({
        drawings: map(imageDrawing('p')),
        remoteImage,
        subscribeRemote: () => () => undefined,
      }),
    ).then(done);
    await vi.advanceTimersByTimeAsync(IMAGE_WAIT_MS - 1);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ leftOut: true }));
  });

  it('an image that loads during the wait is drawn and ends the wait early', async () => {
    vi.useFakeTimers();
    const read = fakeRead();
    let state: RemoteImageResult = 'loading';
    let notify: (url: string) => void = () => undefined;
    const unsubscribe = vi.fn();
    const pending = renderDrawnExport(
      request({
        drawings: map(imageDrawing('p')),
        remoteImage: () => state,
        subscribeRemote: (listener) => {
          notify = listener;
          return unsubscribe;
        },
      }),
    );
    await vi.advanceTimersByTimeAsync(2_000);
    state = loadedView;
    notify(URL_A);
    const result = await pending;
    expect(result.leftOut).toBe(false);
    expect(read.seen().images).toBe(1);
    expect(unsubscribe).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits for the package images too, through their own subscription', async () => {
    vi.useFakeTimers();
    fakeRead();
    let state: PackageImageResult = { state: 'loading' };
    let notify: (key: string) => void = () => undefined;
    const packaged = drawing('p', 'c1', 0, { specId: 'spec' }, [
      { type: 'image', src: 'package:img/a.png', fit: 'fill' } as never,
    ]);
    const pending = renderDrawnExport(
      request({
        drawings: map(packaged),
        packageImage: () => state,
        subscribePackage: (listener) => {
          notify = listener;
          return () => undefined;
        },
      }),
    );
    await vi.advanceTimersByTimeAsync(500);
    state = { state: 'ready', image: {} as CanvasImageSource, width: 4, height: 4 };
    notify('spec\u0000img/a.png');
    const result = await pending;
    expect(result.leftOut).toBe(false);
  });

  it('does not wait for an image no drawing in the region cites', async () => {
    fakeRead();
    const remoteImage = vi.fn((): RemoteImageResult => 'loading');
    const result = await renderDrawnExport(
      request({
        drawings: map({
          ...imageDrawing('far'),
          root: shifted(imageDrawing('far'), 5000),
        }),
        remoteImage,
      }),
    );
    expect(remoteImage).not.toHaveBeenCalled();
    expect(result.leftOut).toBe(false);
  });
});

function shifted(d: LayerDrawing, x: number): FrameNode {
  return { ...d.root, transform: translate(x, 10) };
}

describe('renderDrawnExport: embedded and absent resolvers (review findings)', () => {
  const src = 'data:image/png;base64,AAAA';
  const embedded = (id: string): LayerDrawing =>
    drawing(id, 'c1', 0, {}, [{ type: 'image', src, fit: 'fill' } as never]);

  it('waits for an embedded `data:` image that is still decoding, then draws it', async () => {
    vi.useFakeTimers();
    clearEmbeddedImages();
    const read = fakeRead();
    // The image loader shares one `Image` per source: it is the element the drawing waits for.
    const element = loadEmbeddedImage(src, { onLoad: () => undefined })!;
    Object.defineProperty(element, 'naturalWidth', { value: 4 });
    Object.defineProperty(element, 'naturalHeight', { value: 4 });
    const done = vi.fn();
    const pending = renderDrawnExport(request({ drawings: map(embedded('e')) }));
    void pending.then(done);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(done).not.toHaveBeenCalled();
    element.onload?.(new Event('load'));
    const result = await pending;
    expect(result.leftOut).toBe(false);
    expect(read.seen().images).toBe(1);
    expect(read.seen().emptyImages).toBe(0);
    clearEmbeddedImages();
  });

  it('an embedded image that never decodes ends the wait at 10 s, with `leftOut`', async () => {
    vi.useFakeTimers();
    clearEmbeddedImages();
    fakeRead();
    const pending = renderDrawnExport(request({ drawings: map(embedded('e')) }));
    await vi.advanceTimersByTimeAsync(IMAGE_WAIT_MS);
    expect((await pending).leftOut).toBe(true);
    clearEmbeddedImages();
  });

  it('an embedded image that fails to decode ends the wait at once, without `leftOut`', async () => {
    vi.useFakeTimers();
    clearEmbeddedImages();
    fakeRead();
    const element = loadEmbeddedImage(src, { onLoad: () => undefined })!;
    const pending = renderDrawnExport(request({ drawings: map(embedded('e')) }));
    await vi.advanceTimersByTimeAsync(1_000);
    element.onerror?.(new Event('error'));
    const result = await pending;
    expect(result.leftOut).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    clearEmbeddedImages();
  });

  it('waits for an embedded image used as the fill of an ellipse', async () => {
    vi.useFakeTimers();
    clearEmbeddedImages();
    const read = fakeRead();
    const element = loadEmbeddedImage(src, { onLoad: () => undefined })!;
    Object.defineProperty(element, 'naturalWidth', { value: 4 });
    Object.defineProperty(element, 'naturalHeight', { value: 4 });
    const base = embedded('e');
    const circle = {
      ...baseNode({
        id: 'e',
        name: 'e',
        width: 40,
        height: 20,
        transform: translate(0, 10),
      }),
      type: 'ellipse' as const,
      fills: [{ type: 'image', src, fit: 'fill' } as never],
    };
    const done = vi.fn();
    const pending = renderDrawnExport(
      request({ drawings: map({ ...base, root: circle as never }) }),
    );
    void pending.then(done);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(done).not.toHaveBeenCalled();
    element.onload?.(new Event('load'));
    const result = await pending;
    expect(result.leftOut).toBe(false);
    expect(read.seen().mounted).toContain('e');
    clearEmbeddedImages();
  });

  it('without the resolvers the images are final placeholders: no wait and nothing left out', async () => {
    vi.useFakeTimers();
    fakeRead();
    const result = await renderDrawnExport(
      request({ drawings: map(imageDrawing('p'), packageDrawing()) }),
    );
    expect(result.leftOut).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

function packageDrawing(): LayerDrawing {
  return drawing('pkg', 'c1', 50, { specId: 'spec' }, [
    { type: 'image', src: 'package:img/a.png', fit: 'fill' } as never,
  ]);
}
