// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createFolderStorage } from '../../src/storage/folder';
import { loadPeople } from '../../src/storage/loadPeople';
import { personPhotosOf } from '../../src/storage/personPhotos';
import { createPeopleStore } from '../../src/store/people';
import { MemoryDirectory } from '../storage/memoryFs';

// Stage #4300, CL1 (F6): the photo of a profile created in the session (the profile first, then its photo,
// as the "Create your profile" form does) reaches the decoded photos that the canvas chips read, with no reopen.

async function machine() {
  const root = new MemoryDirectory('p');
  const storage = createFolderStorage(root);
  let n = 0;
  const store = createPeopleStore({
    storage,
    initial: await loadPeople(storage),
    now: () =>
      new Date(Date.parse('2026-12-04T12:00:00.000Z') + ++n * 1000).toISOString(),
    newId: () => 'ana-id',
  });
  await store.settled();
  return store;
}

describe('a profile created in the session shows its photo on the chips', () => {
  it('a photo given right after the profile is created is heard and decoded', async () => {
    const store = await machine();
    const decode = vi.fn(
      async () => ({ close: () => undefined }) as unknown as ImageBitmap,
    );
    const photos = personPhotosOf(store, { decode, onError: () => undefined });
    const heard: string[] = [];
    photos.subscribe((id) => heard.push(id));

    const made = await store.create({ name: 'Ana Costa', email: 'ana@example.com' });
    expect(made.ok).toBe(true);
    // The canvas asks while the profile has no photo yet (the Note is drawn between the two saves, or an
    // earlier drawing already cited her).
    expect(photos.resolve('ana-id').state).toBe('none');

    const done = await store.setPhoto('ana-id', {
      data: new Blob(['photo'], { type: 'image/webp' }),
      extension: 'webp',
    });
    expect(done.ok).toBe(true);
    expect(heard).toContain('ana-id');
    // The next ask (the redraw the notice causes) starts the decode and the photo becomes ready.
    expect(photos.resolve('ana-id').state).toBe('loading');
    await new Promise((r) => setTimeout(r, 0));
    expect(photos.resolve('ana-id').state).toBe('ready');
  });
});
