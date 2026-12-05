import { describe, expect, it, vi } from 'vitest';
import { AvatarBitmaps, type AvatarPhoto } from '../../src/canvas/avatarBitmaps';

// The face bitmaps of the canvas pins (stage #4146, PE7): one decoded `ImageBitmap` per photo, closed
// when the photo changes, disappears or the project closes.

interface Decoded extends ImageBitmap {
  closed: boolean;
}

function setup() {
  const decoded: Decoded[] = [];
  const pending: (() => void)[] = [];
  const decode = vi.fn(
    (blob: Blob) =>
      new Promise<ImageBitmap>((resolve) => {
        pending.push(() => {
          const bitmap: Decoded = {
            width: 256,
            height: 256,
            closed: false,
            close: () => {
              bitmap.closed = true;
            },
            blob,
          } as unknown as Decoded;
          decoded.push(bitmap);
          resolve(bitmap);
        });
      }),
  );
  const onChange = vi.fn();
  const bitmaps = new AvatarBitmaps({ decode, onChange });
  const settle = async () => {
    for (const run of pending.splice(0)) run();
    await Promise.resolve();
    await Promise.resolve();
  };
  return { bitmaps, decode, onChange, decoded, settle };
}

const photo = (id: string, key: string): AvatarPhoto => ({
  id,
  key,
  blob: new Blob([key]),
});

describe('AvatarBitmaps', () => {
  it('decodes each photo once and answers by person id', async () => {
    const { bitmaps, decode, onChange, settle } = setup();
    bitmaps.sync([photo('p1', 'blob:a')]);
    expect(bitmaps.get('p1')).toBeNull();
    await settle();
    expect(bitmaps.get('p1')).not.toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
    bitmaps.sync([photo('p1', 'blob:a')]);
    bitmaps.sync([photo('p1', 'blob:a')]);
    await settle();
    expect(decode).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('a photo that changed is decoded again and the older bitmap is closed', async () => {
    const { bitmaps, decode, decoded, settle } = setup();
    bitmaps.sync([photo('p1', 'blob:a')]);
    await settle();
    bitmaps.sync([photo('p1', 'blob:b')]);
    await settle();
    expect(decode).toHaveBeenCalledTimes(2);
    // Still open: a pin node may point at it until the next render hands it the new one.
    expect(decoded[0]?.closed).toBe(false);
    bitmaps.flushRetired();
    expect(decoded[0]?.closed).toBe(true);
    expect(decoded[1]?.closed).toBe(false);
    expect(bitmaps.get('p1')).toBe(decoded[1]);
  });

  it('a photo that left (removed, or the person is gone) is closed and answers null', async () => {
    const { bitmaps, decoded, onChange, settle } = setup();
    bitmaps.sync([photo('p1', 'blob:a'), photo('p2', 'blob:b')]);
    await settle();
    onChange.mockClear();
    bitmaps.sync([photo('p2', 'blob:b')]);
    expect(decoded[0]?.closed).toBe(false);
    bitmaps.flushRetired();
    expect(decoded[0]?.closed).toBe(true);
    expect(bitmaps.get('p1')).toBeNull();
    expect(bitmaps.get('p2')).not.toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('a decode that finishes after the photo changed or left is closed and never shown', async () => {
    const { bitmaps, decoded, onChange, settle } = setup();
    bitmaps.sync([photo('p1', 'blob:a')]);
    bitmaps.sync([photo('p1', 'blob:b')]);
    await settle();
    expect(decoded[0]?.closed).toBe(true);
    expect(bitmaps.get('p1')).toBe(decoded[1]);
    onChange.mockClear();
    bitmaps.sync([photo('p3', 'blob:c')]);
    bitmaps.sync([]);
    await settle();
    expect(decoded[2]?.closed).toBe(true);
    expect(bitmaps.get('p3')).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('a photo that does not decode is reported once and shows no face', async () => {
    const onError = vi.fn();
    const again = new AvatarBitmaps({
      decode: () => Promise.reject(new Error('bad image')),
      onChange: () => undefined,
      onError,
    });
    again.sync([photo('p1', 'blob:a')]);
    again.sync([photo('p1', 'blob:a')]);
    await Promise.resolve();
    await Promise.resolve();
    expect(again.get('p1')).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('a photo that failed to decode is tried again at the next sync', async () => {
    const decode = vi
      .fn<(blob: Blob) => Promise<ImageBitmap>>()
      .mockRejectedValueOnce(new Error('transient'))
      .mockResolvedValue({ width: 1, height: 1, close: () => undefined } as ImageBitmap);
    const bitmaps = new AvatarBitmaps({
      decode,
      onChange: () => undefined,
      onError: () => undefined,
    });
    bitmaps.sync([photo('p1', 'blob:a')]);
    await Promise.resolve();
    await Promise.resolve();
    expect(bitmaps.get('p1')).toBeNull();
    bitmaps.sync([photo('p1', 'blob:a')]);
    await Promise.resolve();
    await Promise.resolve();
    expect(decode).toHaveBeenCalledTimes(2);
    expect(bitmaps.get('p1')).not.toBeNull();
  });

  it('close() releases every bitmap and ignores what comes later', async () => {
    const { bitmaps, decoded, decode, settle } = setup();
    bitmaps.sync([photo('p1', 'blob:a')]);
    await settle();
    bitmaps.sync([photo('p2', 'blob:b')]);
    bitmaps.close();
    await settle();
    expect(decoded.every((b) => b.closed)).toBe(true);
    expect(bitmaps.get('p1')).toBeNull();
    bitmaps.sync([photo('p3', 'blob:c')]);
    expect(decode).toHaveBeenCalledTimes(2);
  });
});
