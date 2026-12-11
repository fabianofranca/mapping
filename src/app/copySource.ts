// The source of a cross-project paste's image files (stage #3869, decision 2): the project the copy came from, read
// only through `readImage`. It is never written: only the target's session writes project storage.
import type { CopySource } from '../store/session';
import type { ProjectStorage } from '../storage/types';

/**
 * The same-tab source: the source session's storage, narrowed to `readImage`. It stays readable after that session
 * closes (a folder storage keeps its handle, a local one reads through the open library).
 */
export function copySourceOf(storage: ProjectStorage): CopySource {
  return { readImage: (path) => storage.readImage(path) };
}
