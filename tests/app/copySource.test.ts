import { describe, expect, it, vi } from 'vitest';
import { copySourceOf } from '../../src/app/copySource';
import type { ProjectStorage } from '../../src/storage/types';

// The same-tab source of a cross-project paste (stage #3869, decision 2): read-only, `readImage` only.

describe('copySourceOf', () => {
  it('reads an image through the storage and exposes nothing else', async () => {
    const blob = new Blob(['x']);
    const readImage = vi.fn(() => Promise.resolve(blob));
    const storage = { readImage, writeImage: vi.fn() } as unknown as ProjectStorage;
    const source = copySourceOf(storage);
    expect(Object.keys(source)).toEqual(['readImage']);
    expect(await source.readImage('images/a.png')).toBe(blob);
    expect(readImage).toHaveBeenCalledWith('images/a.png');
  });

  it('a missing file is null', async () => {
    const storage = {
      readImage: () => Promise.resolve(null),
    } as unknown as ProjectStorage;
    expect(await copySourceOf(storage).readImage('x')).toBeNull();
  });
});
