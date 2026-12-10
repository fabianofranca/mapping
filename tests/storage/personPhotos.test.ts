import { signal } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import { personPhotosOf, type PersonPhotoSource } from '../../src/storage/personPhotos';

// Stage #4537, C3: the decoded profile photos of a people store, one decode per photo.

interface Decoded extends ImageBitmap {
  closed: boolean;
}

function setup() {
  const urls = signal<ReadonlyMap<string, string>>(new Map());
  const blobs = new Map<string, Blob>();
  const ids = signal<readonly string[]>([]);
  const store: PersonPhotoSource = {
    list: {
      get value() {
        return ids.value.map((id) => ({ id }));
      },
    } as never,
    photoUrl: (id) => urls.value.get(id) ?? null,
    photoBlob: (id) => (urls.value.has(id) ? (blobs.get(id) ?? null) : null),
  };
  const pending: { run: () => void; fail: () => void }[] = [];
  const decoded: Decoded[] = [];
  const decode = vi.fn(
    () =>
      new Promise<ImageBitmap>((resolve, reject) => {
        pending.push({
          run: () => {
            const bitmap: Decoded = {
              width: 256,
              height: 256,
              closed: false,
              close: () => {
                bitmap.closed = true;
              },
            } as unknown as Decoded;
            decoded.push(bitmap);
            resolve(bitmap);
          },
          fail: () => reject(new Error('bad photo')),
        });
      }),
  );
  const photos = personPhotosOf(store, { decode, onError: () => undefined });
  const heard: string[] = [];
  photos.subscribe((id) => heard.push(id));
  const settle = async (fail = false) => {
    for (const p of pending.splice(0)) (fail ? p.fail : p.run)();
    await Promise.resolve();
    await Promise.resolve();
  };
  const setPhoto = (id: string, url: string | null) => {
    const next = new Map(urls.value);
    if (url === null) next.delete(id);
    else {
      next.set(id, url);
      blobs.set(id, new Blob([url]));
    }
    urls.value = next;
  };
  return { photos, decode, decoded, heard, settle, setPhoto, ids, store };
}

describe('personPhotosOf', () => {
  it('decodes one photo once and answers the same bitmap', async () => {
    const t = setup();
    t.ids.value = ['a'];
    t.setPhoto('a', 'blob:1');
    expect(t.photos.resolve('a')).toEqual({ state: 'loading' });
    expect(t.photos.resolve('a')).toEqual({ state: 'loading' });
    await t.settle();
    const view = t.photos.resolve('a');
    expect(view.state).toBe('ready');
    expect(t.photos.resolve('a')).toBe(view);
    expect(t.decode).toHaveBeenCalledTimes(1);
    expect(t.heard).toEqual(['a']);
  });

  it('answers none for a person without a photo', () => {
    const t = setup();
    expect(t.photos.resolve('nobody')).toEqual({ state: 'none' });
    expect(t.decode).not.toHaveBeenCalled();
  });

  it('decodes a new photo again and closes the old bitmap', async () => {
    const t = setup();
    t.setPhoto('a', 'blob:1');
    t.photos.resolve('a');
    await t.settle();
    t.setPhoto('a', 'blob:2');
    expect(t.heard).toContain('a');
    t.photos.resolve('a');
    await t.settle();
    t.photos.flushRetired();
    t.photos.flushRetired();
    expect(t.decode).toHaveBeenCalledTimes(2);
    expect(t.decoded[0]?.closed).toBe(true);
    expect(t.decoded[1]?.closed).toBe(false);
  });

  it('releases the bitmap of a person who leaves', async () => {
    const t = setup();
    t.ids.value = ['a'];
    t.setPhoto('a', 'blob:1');
    t.photos.resolve('a');
    await t.settle();
    t.setPhoto('a', null);
    t.ids.value = [];
    t.photos.flushRetired();
    t.photos.flushRetired();
    expect(t.decoded[0]?.closed).toBe(true);
    expect(t.photos.resolve('a')).toEqual({ state: 'none' });
  });

  it('shows failed after a decode failure and retries on the next change', async () => {
    const t = setup();
    t.setPhoto('a', 'blob:1');
    t.photos.resolve('a');
    await t.settle(true);
    expect(t.photos.resolve('a')).toEqual({ state: 'failed' });
    expect(t.decode).toHaveBeenCalledTimes(1);
    t.setPhoto('a', 'blob:2');
    t.photos.resolve('a');
    await t.settle();
    expect(t.decode).toHaveBeenCalledTimes(2);
    expect(t.photos.resolve('a').state).toBe('ready');
  });

  it('does not cache a missing photo when the URL shows before the bytes', async () => {
    const t = setup();
    t.setPhoto('a', 'blob:1');
    const real = t.store.photoBlob;
    (t.store as { photoBlob: typeof real }).photoBlob = () => null;
    expect(t.photos.resolve('a')).toEqual({ state: 'loading' });
    (t.store as { photoBlob: typeof real }).photoBlob = real;
    t.photos.resolve('a');
    await t.settle();
    expect(t.photos.resolve('a').state).toBe('ready');
  });

  it('is memoized per store', () => {
    const t = setup();
    expect(personPhotosOf(t.store)).toBe(personPhotosOf(t.store));
  });
});
