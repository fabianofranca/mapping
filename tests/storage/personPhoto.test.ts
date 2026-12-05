import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The WebP probe of `imageImport` is cached per module: each test loads the modules afresh.
type PhotoModule = typeof import('../../src/storage/personPhoto');
let photo: PhotoModule;

// `createImageBitmap` and the canvas do not exist in jsdom: both are mocked, and the test reads
// what the crop asked of the canvas.

interface Draw {
  readonly args: readonly number[];
}
interface Encode {
  readonly width: number;
  readonly height: number;
  readonly mime: string | undefined;
  readonly quality: number | undefined;
}

let draws: Draw[];
let encodes: Encode[];
/** MIME types the fake canvas can encode: the others come back as PNG, as in a browser. */
let encodable: Set<string>;
let bitmapOptions: ImageBitmapOptions[];
let closed: number;
let fills: number;

beforeEach(async () => {
  draws = [];
  encodes = [];
  encodable = new Set(['image/webp', 'image/jpeg']);
  bitmapOptions = [];
  closed = 0;
  fills = 0;
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async (_data: Blob, options?: ImageBitmapOptions) => {
      bitmapOptions.push(options ?? {});
      return { width: 1000, height: 600, close: () => (closed += 1) };
    }),
  );
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
    if (tag !== 'canvas') return create(tag);
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: (...args: number[]) => draws.push({ args: args.slice(1) }),
        fillRect: () => (fills += 1),
        fillStyle: '',
        imageSmoothingQuality: 'low',
      }),
      toBlob: (
        cb: (b: Blob | null) => void,
        mime: string | undefined,
        quality: number | undefined,
      ) => {
        encodes.push({ width: canvas.width, height: canvas.height, mime, quality });
        const type = mime !== undefined && encodable.has(mime) ? mime : 'image/png';
        cb(new Blob(['encoded'], { type }));
      },
    };
    return canvas as unknown as HTMLCanvasElement;
  });
  vi.resetModules();
  photo = await import('../../src/storage/personPhoto');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const square = { x: 100, y: 50, size: 400 };

describe('cropPersonPhoto', () => {
  it('draws the square at 256×256 and encodes WebP at 0.85', async () => {
    const result = await photo.cropPersonPhoto(new Blob(['x']), square);
    expect(photo.PERSON_PHOTO_SIZE).toBe(256);
    expect(photo.PERSON_PHOTO_QUALITY).toBe(0.85);
    expect(result.extension).toBe('webp');
    expect(result.data.type).toBe('image/webp');
    // The last encode is the photo (the first one may be the WebP feature probe).
    expect(encodes.at(-1)).toEqual({
      width: 256,
      height: 256,
      mime: 'image/webp',
      quality: 0.85,
    });
    expect(draws).toEqual([{ args: [100, 50, 400, 400, 0, 0, 256, 256] }]);
    expect(closed).toBe(1);
  });

  it('decodes with the EXIF orientation applied', async () => {
    await photo.cropPersonPhoto(new Blob(['x']), square);
    expect(bitmapOptions[0]).toMatchObject({ imageOrientation: 'from-image' });
  });

  it('falls back to JPEG on a white background when the browser does not encode WebP', async () => {
    encodable.delete('image/webp');
    const result = await photo.cropPersonPhoto(new Blob(['x']), square);
    expect(result.extension).toBe('jpg');
    expect(result.data.type).toBe('image/jpeg');
    expect(encodes.at(-1)).toMatchObject({ width: 256, height: 256, mime: 'image/jpeg' });
    expect(fills).toBeGreaterThan(0);
  });

  it('keeps the square inside the image', async () => {
    // The image is 1000×600: a square past the edges is moved back in, and one bigger than the
    // shorter side shrinks to it.
    await photo.cropPersonPhoto(new Blob(['x']), { x: 900, y: 500, size: 400 });
    expect(draws.at(-1)?.args).toEqual([600, 200, 400, 400, 0, 0, 256, 256]);
    await photo.cropPersonPhoto(new Blob(['x']), { x: 100, y: -50, size: 2000 });
    expect(draws.at(-1)?.args).toEqual([100, 0, 600, 600, 0, 0, 256, 256]);
  });

  it('rejects a square that is not a finite number instead of storing a blank photo', async () => {
    for (const bad of [
      { x: Number.NaN, y: 0, size: 100 },
      { x: 0, y: Number.POSITIVE_INFINITY, size: 100 },
      { x: 0, y: 0, size: Number.NaN },
    ]) {
      await expect(photo.cropPersonPhoto(new Blob(['x']), bad)).rejects.toThrow(
        'invalid photo square',
      );
    }
    expect(closed).toBe(3);
    expect(draws).toEqual([]);
  });

  it('rejects an image the browser cannot decode', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        throw new Error('bad image');
      }),
    );
    await expect(photo.cropPersonPhoto(new Blob(['x']), square)).rejects.toThrow();
  });

  it('closes the bitmap even when drawing fails', async () => {
    vi.spyOn(document, 'createElement').mockImplementation(
      () =>
        ({ width: 0, height: 0, getContext: () => null }) as unknown as HTMLCanvasElement,
    );
    await expect(photo.cropPersonPhoto(new Blob(['x']), square)).rejects.toThrow();
    expect(closed).toBe(1);
  });
});

describe('photo URLs', () => {
  it('photoObjectUrl makes a blob: URL and revokePhotoUrl releases it', () => {
    const create = vi.fn(() => 'blob:photo-1');
    const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
    const blob = new Blob(['x'], { type: 'image/webp' });
    expect(photo.photoObjectUrl(blob)).toBe('blob:photo-1');
    expect(create).toHaveBeenCalledWith(blob);
    photo.revokePhotoUrl('blob:photo-1');
    expect(revoke).toHaveBeenCalledWith('blob:photo-1');
  });

  it('revokePhotoUrl ignores a missing URL and never throws', () => {
    const revoke = vi.fn(() => {
      throw new Error('boom');
    });
    vi.stubGlobal('URL', { createObjectURL: vi.fn(), revokeObjectURL: revoke });
    expect(() => photo.revokePhotoUrl(null)).not.toThrow();
    expect(revoke).not.toHaveBeenCalled();
    expect(() => photo.revokePhotoUrl('blob:x')).not.toThrow();
  });
});

describe('decodePersonPhoto', () => {
  it('decodes the stored photo to an ImageBitmap', async () => {
    const bitmap = await photo.decodePersonPhoto(new Blob(['x'], { type: 'image/webp' }));
    expect(bitmap).toMatchObject({ width: 1000, height: 600 });
  });
});
