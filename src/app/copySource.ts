// The source of a cross-project paste's image files (stage #3869, decision 2): the project the copy came from, read
// only through `readImage`. It is never written: only the target's session writes project storage.
import { createFolderStorage, ensurePermission } from '../storage/folder';
import type { CopySourceDescriptor } from '../storage/copyStash';
import type { ProjectStorage } from '../storage/types';
import type { CopySource } from '../store/session';
import { reportError } from '../utils/report';
import { localLibrary, recentFolderHandle } from './recents';

/**
 * The same-tab source: the source session's storage, narrowed to `readImage`. It stays readable after that session
 * closes (a folder storage keeps its handle, a local one reads through the open library).
 */
export function copySourceOf(storage: Pick<ProjectStorage, 'readImage'>): CopySource {
  return { readImage: (path) => storage.readImage(path) };
}

/**
 * What another tab needs to read the files again (decision 2): a local project's id, or the recents entry of the
 * folder (its `copyId`). `null` for a storage that cannot be found again (a folder with no copy id).
 */
export function copySourceDescriptorOf(
  storage: ProjectStorage,
): CopySourceDescriptor | null {
  if (storage.kind === 'local') {
    const id: unknown = Reflect.get(storage, 'id');
    return typeof id === 'string' ? { kind: 'local', id } : null;
  }
  return storage.copyId === undefined
    ? null
    : { kind: 'folder', entryId: storage.copyId };
}

/** Does the copy carry a container with an image file? Without one, no source is opened (decision 2). */
export function hasFiles(snapshot: {
  readonly containers: readonly { readonly file: string | null }[];
}): boolean {
  return snapshot.containers.some((c) => c.file !== null);
}

/** The source of a copy that reads no file: it is never asked for one. */
export function noFilesSource(): CopySource {
  return { readImage: () => Promise.resolve(null) };
}

async function openLocal(id: string): Promise<CopySource | null> {
  const library = localLibrary();
  if (!library || !(await library.get(id))) return null;
  return copySourceOf(library.open(id));
}

async function openFolder(entryId: string): Promise<CopySource | null> {
  const handle = await recentFolderHandle(entryId);
  if (!handle) return null;
  // Inside the paste gesture: Chrome may show the folder prompt here.
  if (!(await ensurePermission(handle))) return null;
  return copySourceOf(createFolderStorage(handle));
}

/**
 * Opens a stash copy's source in the pasting tab. `null` (`source-missing`) when it cannot be opened: a removed
 * project, a folder outside the recents (or in OPFS) and a refused permission.
 */
export async function openCopySource(
  descriptor: CopySourceDescriptor,
): Promise<CopySource | null> {
  try {
    return descriptor.kind === 'local'
      ? await openLocal(descriptor.id)
      : await openFolder(descriptor.entryId);
  } catch (e) {
    reportError('copy.source', e);
    return null;
  }
}
