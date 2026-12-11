import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  copySourceDescriptorOf,
  copySourceOf,
  hasFiles,
  noFilesSource,
  openCopySource,
} from '../../src/app/copySource';
import type { ProjectStorage } from '../../src/storage/types';

const mocks = vi.hoisted(() => ({
  localLibrary: vi.fn(),
  recentFolderHandle: vi.fn(),
  ensurePermission: vi.fn(),
  createFolderStorage: vi.fn(),
}));

vi.mock('../../src/app/recents', () => ({
  localLibrary: mocks.localLibrary,
  recentFolderHandle: mocks.recentFolderHandle,
}));
vi.mock('../../src/storage/folder', () => ({
  ensurePermission: mocks.ensurePermission,
  createFolderStorage: mocks.createFolderStorage,
}));

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
});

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

describe('copySourceDescriptorOf', () => {
  it('describes a local project by its id', () => {
    const storage = {
      kind: 'local',
      id: 'p1',
      copyId: 'p1',
    } as unknown as ProjectStorage;
    expect(copySourceDescriptorOf(storage)).toEqual({ kind: 'local', id: 'p1' });
  });

  it('describes a folder by its copy id (the recents entry)', () => {
    const storage = { kind: 'folder', copyId: 'e1' } as unknown as ProjectStorage;
    expect(copySourceDescriptorOf(storage)).toEqual({ kind: 'folder', entryId: 'e1' });
  });

  it('has no descriptor for a folder without a copy id', () => {
    const storage = { kind: 'folder' } as unknown as ProjectStorage;
    expect(copySourceDescriptorOf(storage)).toBeNull();
  });
});

describe('hasFiles', () => {
  it('is true only when a copied container has a file', () => {
    expect(hasFiles({ containers: [{ file: null }, { file: 'images/a.png' }] })).toBe(
      true,
    );
    expect(hasFiles({ containers: [{ file: null }] })).toBe(false);
    expect(hasFiles({ containers: [] })).toBe(false);
  });

  it('a no-files source reads nothing', async () => {
    expect(await noFilesSource().readImage('images/a.png')).toBeNull();
  });
});

describe('openCopySource', () => {
  it('opens a local project through the library', async () => {
    const blob = new Blob(['x']);
    const storage = { readImage: vi.fn(() => Promise.resolve(blob)) };
    mocks.localLibrary.mockReturnValue({
      get: vi.fn(() => Promise.resolve({ id: 'p1' })),
      open: vi.fn(() => storage),
    });
    const source = await openCopySource({ kind: 'local', id: 'p1' });
    expect(await source?.readImage('images/a.png')).toBe(blob);
  });

  it('a removed local project is missing', async () => {
    mocks.localLibrary.mockReturnValue({
      get: vi.fn(() => Promise.resolve(undefined)),
      open: vi.fn(),
    });
    expect(await openCopySource({ kind: 'local', id: 'gone' })).toBeNull();
  });

  it('without a local library the source is missing', async () => {
    mocks.localLibrary.mockReturnValue(null);
    expect(await openCopySource({ kind: 'local', id: 'p1' })).toBeNull();
  });

  it('opens a folder through its entry handle, asking permission and reading without a copyId', async () => {
    const handle = { name: 'f' };
    const folder = { readImage: vi.fn(() => Promise.resolve(new Blob(['y']))) };
    mocks.recentFolderHandle.mockResolvedValue(handle);
    mocks.ensurePermission.mockResolvedValue(true);
    mocks.createFolderStorage.mockReturnValue(folder);
    const source = await openCopySource({ kind: 'folder', entryId: 'e1' });
    expect(mocks.recentFolderHandle).toHaveBeenCalledWith('e1');
    expect(mocks.ensurePermission).toHaveBeenCalledWith(handle);
    expect(mocks.createFolderStorage).toHaveBeenCalledWith(handle);
    expect(await source?.readImage('images/a.png')).toBeInstanceOf(Blob);
  });

  it('a folder outside the recents (or in OPFS) is missing', async () => {
    mocks.recentFolderHandle.mockResolvedValue(null);
    expect(await openCopySource({ kind: 'folder', entryId: 'x' })).toBeNull();
    expect(mocks.ensurePermission).not.toHaveBeenCalled();
  });

  it('a refused folder permission is missing', async () => {
    mocks.recentFolderHandle.mockResolvedValue({ name: 'f' });
    mocks.ensurePermission.mockResolvedValue(false);
    expect(await openCopySource({ kind: 'folder', entryId: 'e1' })).toBeNull();
    expect(mocks.createFolderStorage).not.toHaveBeenCalled();
  });

  it('a permission call that throws is missing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.recentFolderHandle.mockResolvedValue({ name: 'f' });
    mocks.ensurePermission.mockRejectedValue(new Error('denied'));
    expect(await openCopySource({ kind: 'folder', entryId: 'e1' })).toBeNull();
  });
});
