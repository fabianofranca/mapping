import { deflate as nativeDeflate, type Deflate } from './deflate';
import { hashObject, objectBytes, sha1 as nativeSha1, type Sha1 } from './hash';
import { serializeCommit, serializeTree } from './objects';
import type { GitCommit, GitObjectType, GitTreeEntry } from './objects';
import type { DirectoryHandleLike } from '../folder';
import type { GitRepo } from './repo';

// Writes loose objects (`objects/aa/<38 hex>`, deflated `<type> <size>\0<content>`), never a pack.
// An object already in the repository, loose or packed, is not written again. A file is named by
// its content, so the write goes straight to the final name (the File System Access API has no
// rename; the browser swaps the file in on close).

export interface NewGitObject {
  readonly type: GitObjectType;
  readonly content: Uint8Array;
}

export interface WriteObjectsOptions {
  /** Defaults to the native `crypto.subtle`. */
  readonly sha1?: Sha1;
  /** Defaults to the native `CompressionStream`. */
  readonly deflate?: Deflate;
}

export interface WriteObjectsResult {
  /** The id of each object, in the order given (duplicates repeat their id). */
  readonly hashes: readonly string[];
  /** The ids written now (each once). */
  readonly written: readonly string[];
  /** The ids not written: already in the repository, or repeated in the list. */
  readonly skipped: readonly string[];
}

async function fileExists(folder: DirectoryHandleLike, name: string): Promise<boolean> {
  try {
    await folder.getFileHandle(name);
    return true;
  } catch (error) {
    const kind = (error as { name?: string } | null)?.name;
    if (kind === 'NotFoundError' || kind === 'TypeMismatchError') return false;
    throw error;
  }
}

async function writeLoose(
  git: DirectoryHandleLike,
  hash: string,
  object: NewGitObject,
  deflate: Deflate,
): Promise<void> {
  const bytes = await deflate(objectBytes(object.type, object.content));
  const objects = await git.getDirectoryHandle('objects', { create: true });
  const folder = await objects.getDirectoryHandle(hash.slice(0, 2), { create: true });
  const name = hash.slice(2);
  const existed = await fileExists(folder, name);
  const handle = await folder.getFileHandle(name, { create: true });
  try {
    const writable = await handle.createWritable();
    try {
      await writable.write(new Blob([bytes as Uint8Array<ArrayBuffer>]));
      await writable.close();
    } catch (error) {
      await writable.abort(error).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    // `getFileHandle(create)` made an empty file: an empty object would corrupt the repository.
    // A file that was already there is someone else's valid object: it stays.
    if (!existed) await folder.removeEntry(name).catch(() => undefined);
    throw error;
  }
}

/** Hashes and writes the objects that the repository does not have yet. */
export async function writeObjects(
  git: DirectoryHandleLike,
  repo: Pick<GitRepo, 'hasObject'>,
  objects: readonly NewGitObject[],
  options: WriteObjectsOptions = {},
): Promise<WriteObjectsResult> {
  const digest = options.sha1 ?? nativeSha1;
  const deflate = options.deflate ?? nativeDeflate;
  const hashes: string[] = [];
  const written: string[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const object of objects) {
    const hash = await hashObject(object.type, object.content, digest);
    hashes.push(hash);
    if (seen.has(hash) || (await repo.hasObject(hash))) {
      skipped.push(hash);
    } else {
      await writeLoose(git, hash, object, deflate);
      written.push(hash);
    }
    seen.add(hash);
  }
  return { hashes, written, skipped };
}

async function writeOne(
  git: DirectoryHandleLike,
  repo: Pick<GitRepo, 'hasObject'>,
  object: NewGitObject,
  options: WriteObjectsOptions,
): Promise<string> {
  const result = await writeObjects(git, repo, [object], options);
  return result.hashes[0] ?? '';
}

export function writeBlob(
  git: DirectoryHandleLike,
  repo: Pick<GitRepo, 'hasObject'>,
  content: Uint8Array,
  options: WriteObjectsOptions = {},
): Promise<string> {
  return writeOne(git, repo, { type: 'blob', content }, options);
}

export function writeTree(
  git: DirectoryHandleLike,
  repo: Pick<GitRepo, 'hasObject'>,
  entries: readonly Pick<GitTreeEntry, 'mode' | 'name' | 'hash'>[],
  options: WriteObjectsOptions = {},
): Promise<string> {
  return writeOne(git, repo, { type: 'tree', content: serializeTree(entries) }, options);
}

export function writeCommit(
  git: DirectoryHandleLike,
  repo: Pick<GitRepo, 'hasObject'>,
  commit: GitCommit,
  options: WriteObjectsOptions = {},
): Promise<string> {
  return writeOne(
    git,
    repo,
    { type: 'commit', content: serializeCommit(commit) },
    options,
  );
}
