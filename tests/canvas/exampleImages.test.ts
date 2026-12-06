// Cache of the Catalog gallery images: generates once per key; the rasterizer is injected.
import Konva from 'konva';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { installFakeCanvas } from './harness';
import {
  type ExampleImageKey,
  type ExampleImageOptions,
  createExampleImageCache,
  renderSceneToDataUrl,
} from '../../src/canvas/components/exampleImages';
import {
  type RemoteImageView,
  clearEmbeddedImages,
} from '../../src/canvas/components/imageLoader';
import { type FrameNode, baseNode } from '../../src/model/components/scene';

const root: FrameNode = {
  ...baseNode({
    id: 'r',
    name: 'r',
    width: 40,
    height: 20,
    fills: [{ type: 'solid', color: '#ff0000' }],
  }),
  type: 'frame',
  clip: false,
  cornerRadius: 0,
  children: [],
};
const key: ExampleImageKey = {
  specId: 'm3',
  version: 1,
  typeId: 'button',
  example: 'preview',
  width: 40,
  height: 20,
  mode: '',
  fontsEpoch: 0,
  imagesEpoch: 0,
};

describe('example image cache', () => {
  it('returns the same image and generates once per key', () => {
    const rasterize = vi.fn(() => `data:image/png;base64,${Math.random()}`);
    const cache = createExampleImageCache(rasterize);
    const a = cache.get(key, () => root);
    const b = cache.get(key, () => root);
    expect(a?.url).toBe(b?.url);
    expect(rasterize).toHaveBeenCalledTimes(1);
    expect(cache.size).toBe(1);
  });

  it('different keys (version, size, example, epoch) generate new images', () => {
    const rasterize = vi.fn(() => `data:image/png;base64,${Math.random()}`);
    const cache = createExampleImageCache(rasterize);
    cache.get(key, () => root);
    cache.get({ ...key, version: 2 }, () => root);
    cache.get({ ...key, width: 80 }, () => root);
    cache.get({ ...key, example: 'Outlined' }, () => root);
    cache.get({ ...key, fontsEpoch: 1 }, () => root);
    cache.get({ ...key, imagesEpoch: 1 }, () => root);
    expect(rasterize).toHaveBeenCalledTimes(6);
  });

  // CP6 (decision 16 of #3300): the mode is part of the scene.
  it('two modes are two entries, and the default mode ("") is its own', () => {
    const rasterize = vi.fn(() => `data:image/png;base64,${Math.random()}`);
    const cache = createExampleImageCache(rasterize);
    const light = cache.get({ ...key, mode: 'light' }, () => root);
    const dark = cache.get({ ...key, mode: 'dark' }, () => root);
    cache.get(key, () => root);
    expect(light?.url).not.toBe(dark?.url);
    expect(rasterize).toHaveBeenCalledTimes(3);
    expect(cache.size).toBe(3);
    cache.get({ ...key, mode: 'dark' }, () => root);
    expect(rasterize).toHaveBeenCalledTimes(3);
  });

  it('the images epoch invalidates the entry: the image that finishes loading is redrawn', () => {
    const rasterize = vi.fn(() => `data:image/png;base64,${Math.random()}`);
    const cache = createExampleImageCache(rasterize);
    const before = cache.get(key, () => root);
    expect(cache.get(key, () => root)?.url).toBe(before?.url);
    const after = cache.get({ ...key, imagesEpoch: 1 }, () => root);
    expect(after?.url).not.toBe(before?.url);
    expect(rasterize).toHaveBeenCalledTimes(2);
  });

  it('peek returns the stored image while its stamp holds and never draws', () => {
    const rasterize = vi.fn(() => `data:image/png;base64,${Math.random()}`);
    const cache = createExampleImageCache(rasterize);
    expect(cache.peek(key)).toBeNull();
    expect(rasterize).not.toHaveBeenCalled();
    const stored = cache.get(key, () => root);
    expect(cache.peek(key)).toBe(stored);
    // A stale stamp (either epoch) or another scene is a miss; nothing is drawn.
    expect(cache.peek({ ...key, fontsEpoch: 1 })).toBeNull();
    expect(cache.peek({ ...key, imagesEpoch: 1 })).toBeNull();
    expect(cache.peek({ ...key, example: 'Outlined' })).toBeNull();
    expect(rasterize).toHaveBeenCalledTimes(1);
  });

  it('keeps one entry per scene: old epochs do not pile up', () => {
    const rasterize = vi.fn(() => `data:image/png;base64,${Math.random()}`);
    const cache = createExampleImageCache(rasterize);
    for (let epoch = 0; epoch < 5; epoch += 1) {
      cache.get({ ...key, fontsEpoch: epoch, imagesEpoch: epoch }, () => root);
    }
    expect(rasterize).toHaveBeenCalledTimes(5);
    expect(cache.size).toBe(1);
    // Another scene is another entry.
    cache.get({ ...key, example: 'Outlined' }, () => root);
    expect(cache.size).toBe(2);
  });

  it('get returns the url with the size of the drawn area, in units (decision 14)', () => {
    const cache = createExampleImageCache(() => 'data:image/png;base64,AAAA');
    expect(cache.get(key, () => root)).toEqual({
      url: 'data:image/png;base64,AAAA',
      width: 40,
      height: 20,
    });
    const shadowed: FrameNode = {
      ...root,
      effects: [{ color: '#000000', offset: { x: 0, y: 2 }, blur: 6 }],
    };
    // reach 6: left/right 6, top 4, bottom 8
    expect(cache.get({ ...key, example: 'Raised' }, () => shadowed)).toEqual({
      url: 'data:image/png;base64,AAAA',
      width: 52,
      height: 32,
    });
  });

  it('keeps the drawing warnings together with the image, per key', () => {
    const warning = { code: 'inner-shadow' } as const;
    const rasterize = vi.fn((_: FrameNode, options: ExampleImageOptions) => {
      options.onWarnings?.([warning]);
      return 'data:image/png;base64,AAAA';
    });
    const cache = createExampleImageCache(rasterize);
    expect(cache.warnings(key)).toEqual([]);
    cache.get(key, () => root);
    expect(cache.warnings(key)).toEqual([warning]);
    expect(cache.warnings({ ...key, example: 'Outlined' })).toEqual([]);
  });

  it('without a drawing it keeps nothing and clear empties', () => {
    const cache = createExampleImageCache(() => 'data:x');
    expect(cache.get(key, () => null)).toBeNull();
    expect(cache.size).toBe(0);
    cache.get(key, () => root);
    cache.clear();
    expect(cache.size).toBe(0);
  });
});

describe('renderSceneToDataUrl', () => {
  beforeAll(() => installFakeCanvas());
  it('draws on an off-screen Stage and destroys it', () => {
    const before = Konva.stages.length;
    const spy = vi
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/png;base64,AAAA');
    const url = renderSceneToDataUrl(root, { background: '#ffffff' });
    expect(url).toBe('data:image/png;base64,AAAA');
    expect(Konva.stages.length).toBe(before);
    spy.mockRestore();
  });

  describe('the drawn area (decision 14)', () => {
    const raised: FrameNode = {
      ...root,
      effects: [{ color: '#000000', offset: { x: 2, y: 3 }, blur: 4, spread: 1 }],
    };

    /** What the stage and the layer looked like at the moment of the pixel read. */
    function readAt(scene: FrameNode, background?: string) {
      let seen:
        | {
            width: number;
            height: number;
            pixelRatio: number | undefined;
            layer: { x: number; y: number };
            back: { x: number; y: number; width: number; height: number } | null;
          }
        | undefined;
      const read = vi
        .spyOn(Konva.Stage.prototype, 'toDataURL')
        .mockImplementation(function (
          this: Konva.Stage,
          config?: { pixelRatio?: number },
        ) {
          const layer = this.getLayers()[0]!;
          const first = layer.getChildren()[0];
          seen = {
            width: this.width(),
            height: this.height(),
            pixelRatio: config?.pixelRatio,
            layer: { x: layer.x(), y: layer.y() },
            back:
              background !== undefined && first
                ? {
                    x: first.x(),
                    y: first.y(),
                    width: first.width(),
                    height: first.height(),
                  }
                : null,
          };
          return 'data:image/png;base64,AAAA';
        });
      try {
        renderSceneToDataUrl(scene, background === undefined ? {} : { background });
      } finally {
        read.mockRestore();
      }
      return seen!;
    }

    it('the stage takes the area and the layer moves by (-x, -y)', () => {
      // reach 5: left 3, right 7, top 2, bottom 8 → x -3, y -2, 50 × 30
      const seen = readAt(raised);
      expect(seen.width).toBe(50);
      expect(seen.height).toBe(30);
      expect(seen.layer).toEqual({ x: 3, y: 2 });
      expect(seen.pixelRatio).toBe(2);
    });

    it('background fills the whole area, not only the box', () => {
      expect(readAt(raised, '#ffffff').back).toEqual({
        x: -3,
        y: -2,
        width: 50,
        height: 30,
      });
    });

    it('a scene with no effects keeps the box and the layer in place', () => {
      const seen = readAt(root);
      expect([seen.width, seen.height]).toEqual([40, 20]);
      expect(seen.layer).toEqual({ x: 0, y: 0 });
    });
  });

  describe('the background and a blendMode (decision 3 of #3131)', () => {
    const blended: FrameNode = {
      ...root,
      children: [
        {
          ...baseNode({
            id: 'shade',
            name: 'shade',
            width: 40,
            height: 20,
            fills: [{ type: 'solid', color: '#808080' }],
          }),
          type: 'rect',
          cornerRadius: 0,
          blendMode: 'multiply',
        },
      ],
    };

    /** The layers of the stage at the moment of the pixel read, and what each one holds. */
    function layersAtRead(scene: FrameNode, background?: string) {
      let seen: { count: number; kinds: string[][]; ops: unknown[] } | undefined;
      const read = vi
        .spyOn(Konva.Stage.prototype, 'toDataURL')
        .mockImplementation(function (this: Konva.Stage) {
          const layers = this.getLayers();
          seen = {
            count: layers.length,
            kinds: layers.map((layer) =>
              layer.getChildren().map((node) => node.getClassName()),
            ),
            ops: layers.map((layer) =>
              (layer.find('Group') as Konva.Group[]).map(
                (group) => group.attrs.globalCompositeOperation,
              ),
            ),
          };
          return 'data:image/png;base64,AAAA';
        });
      try {
        renderSceneToDataUrl(scene, background === undefined ? {} : { background });
      } finally {
        read.mockRestore();
      }
      return seen!;
    }

    it('the background has its own layer below the drawing, in the same stage', () => {
      const seen = layersAtRead(blended, '#ffffff');
      expect(seen.count).toBe(2);
      // The first layer holds only the background rectangle; the drawing is in the second one.
      expect(seen.kinds[0]).toEqual(['Rect']);
      expect(seen.kinds[1]).toEqual(['Group']);
      expect(seen.ops[0]).toEqual([]);
      expect(seen.ops[1]).toContain('multiply');
    });

    it('with no background there is a single layer with the drawing', () => {
      const seen = layersAtRead(blended);
      expect(seen.count).toBe(1);
      expect(seen.kinds[0]).toEqual(['Group']);
    });

    it('both layers move by the same offset, so the background still fills the drawn area', () => {
      const offsets: { x: number; y: number }[] = [];
      const read = vi
        .spyOn(Konva.Stage.prototype, 'toDataURL')
        .mockImplementation(function (this: Konva.Stage) {
          for (const layer of this.getLayers())
            offsets.push({ x: layer.x(), y: layer.y() });
          return 'data:image/png;base64,AAAA';
        });
      try {
        renderSceneToDataUrl(
          {
            ...blended,
            effects: [{ color: '#000000', offset: { x: 2, y: 3 }, blur: 4, spread: 1 }],
          },
          { background: '#ffffff' },
        );
      } finally {
        read.mockRestore();
      }
      expect(offsets).toEqual([
        { x: 3, y: 2 },
        { x: 3, y: 2 },
      ]);
    });
  });

  describe('embedded images (data:)', () => {
    const embedded: FrameNode = {
      ...baseNode({ id: 'card', name: 'card', width: 40, height: 40 }),
      type: 'frame',
      clip: false,
      cornerRadius: 0,
      fills: [],
      children: [
        {
          ...baseNode({ id: 'img', name: 'img', width: 40, height: 40 }),
          type: 'rect',
          cornerRadius: 0,
          fills: [{ type: 'image', src: 'data:image/png;base64,QUJD' }],
        },
      ],
    };

    class FakeImage {
      static instances: FakeImage[] = [];
      naturalWidth = 10;
      naturalHeight = 10;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      src = '';
      constructor() {
        FakeImage.instances.push(this);
      }
    }

    /** The Konva images with pixels at the moment of the read (`toDataURL`). */
    function loadedAtRead(): number {
      const layers: Konva.Layer[] = [];
      const add = vi.spyOn(Konva.Layer.prototype, 'add').mockImplementation(function (
        this: Konva.Layer,
        ...nodes: Array<Konva.Group | Konva.Shape>
      ) {
        layers.push(this);
        return Konva.Container.prototype.add.apply(this, nodes) as never;
      });
      let seen = -1;
      const read = vi
        .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
        .mockImplementation(() => {
          seen = (layers[0]?.find('Image') as Konva.Image[]).filter((i) =>
            i.image(),
          ).length;
          return 'data:image/png;base64,AAAA';
        });
      try {
        renderSceneToDataUrl(embedded, {});
      } finally {
        add.mockRestore();
        read.mockRestore();
      }
      return seen;
    }

    it('the scene PNG comes out with the embedded image after it loads', () => {
      const original = globalThis.Image;
      globalThis.Image = FakeImage as unknown as typeof Image;
      clearEmbeddedImages();
      FakeImage.instances = [];
      try {
        // First read: the image is still decoding, the PNG comes out with the placeholder.
        expect(loadedAtRead()).toBe(0);
        FakeImage.instances[0]?.onload?.();
        // The embedded images epoch changed: the new PNG carries the decoded image.
        expect(loadedAtRead()).toBe(1);
        expect(FakeImage.instances).toHaveLength(1);
      } finally {
        globalThis.Image = original;
        clearEmbeddedImages();
      }
    });

    it('hands the drawing warnings to whoever asks', () => {
      const unknown: FrameNode = {
        ...embedded,
        children: [
          {
            ...baseNode({ id: 'u', name: 'u', width: 5, height: 5 }),
            type: 'unknown',
            sourceType: 'STICKY',
          },
        ],
      };
      const read = vi
        .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
        .mockReturnValue('data:image/png;base64,AAAA');
      const heard: unknown[] = [];
      renderSceneToDataUrl(unknown, { onWarnings: (w) => heard.push(...w) });
      read.mockRestore();
      expect(heard).toEqual([{ code: 'unknown-node', params: { type: 'STICKY' } }]);
    });
  });

  describe('remote images', () => {
    const URL = 'https://cdn.example.com/a.png';
    const withImage: FrameNode = {
      ...baseNode({ id: 'card', name: 'card', width: 40, height: 40 }),
      type: 'frame',
      clip: false,
      cornerRadius: 0,
      fills: [],
      children: [
        {
          ...baseNode({ id: 'img', name: 'img', width: 40, height: 40 }),
          type: 'rect',
          cornerRadius: 0,
          fills: [{ type: 'image', url: URL }],
        },
      ],
    };
    const image = { width: 10, height: 10 } as unknown as CanvasImageSource;

    /** How many `KonvaImage` the scene had at the moment of the pixel read. */
    function imagesAtRead(remoteImage: (url: string) => RemoteImageView): number {
      const layers: Konva.Layer[] = [];
      const add = vi.spyOn(Konva.Layer.prototype, 'add').mockImplementation(function (
        this: Konva.Layer,
        ...nodes: Array<Konva.Group | Konva.Shape>
      ) {
        layers.push(this);
        return Konva.Container.prototype.add.apply(this, nodes) as never;
      });
      let seen = -1;
      const read = vi
        .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
        .mockImplementation(() => {
          seen = layers[0]?.find('Image').length ?? -1;
          return 'data:image/png;base64,AAAA';
        });
      try {
        renderSceneToDataUrl(withImage, { remoteImage });
      } finally {
        add.mockRestore();
        read.mockRestore();
      }
      return seen;
    }

    it('opaque image (no CORS) never enters what is read back: the placeholder applies', () => {
      expect(
        imagesAtRead(() => ({ state: 'opaque', image, width: 10, height: 10 })),
      ).toBe(0);
    });

    it('image with CORS enters; without the function, the placeholder', () => {
      expect(
        imagesAtRead(() => ({ state: 'loaded', image, width: 10, height: 10 })),
      ).toBe(1);
      expect(imagesAtRead(() => ({ state: 'loading' }))).toBe(0);
      const read = vi
        .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
        .mockReturnValue('data:image/png;base64,AAAA');
      expect(renderSceneToDataUrl(withImage, {})).toBe('data:image/png;base64,AAAA');
      read.mockRestore();
    });

    it('the rasterizer asks the function for the URL from the options', () => {
      const remoteImage = vi.fn((): RemoteImageView => ({ state: 'loading' }));
      imagesAtRead(remoteImage);
      expect(remoteImage).toHaveBeenCalledWith(URL);
    });
  });
});
