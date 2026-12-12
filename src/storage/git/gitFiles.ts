import type { DirectoryHandleLike, FileHandleLike } from '../folder';
import type { GitWriteResult } from './errors';
import { bytesToHex } from './objects';

/**
 * Writing a file in `.git` follows git's lock files (decision 3 of stage #4763): `<file>.lock` must
 * not exist (else the write stops with `locked`, and the app never deletes a lock it did not
 * create); the app creates the lock, checks the value it read before, replaces the file through
 * `createWritable` (the browser swaps the file in on `close`, so the disk holds the old content or
 * the new one, never half) and removes its lock, on failure too. The File System Access API has no
 * exclusive create, so "absent" and "create" are two steps; the window is small, and git reports the
 * lock as usual if it runs in between.
 */

/** Missing, or of the other kind (a file where a folder is expected, or the opposite). */
const isNotFound = (error: unknown): boolean => {
  // By name, not `instanceof Error`: a DOMException from another realm (jsdom, Node) is no `Error` here.
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotFoundError' || name === 'TypeMismatchError';
};

async function directoryOf(
  git: DirectoryHandleLike,
  folders: readonly string[],
): Promise<DirectoryHandleLike> {
  let dir = git;
  for (const name of folders) dir = await dir.getDirectoryHandle(name, { create: true });
  return dir;
}

async function fileOrNull(
  dir: DirectoryHandleLike,
  name: string,
): Promise<FileHandleLike | null> {
  try {
    return await dir.getFileHandle(name);
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/** The bytes of a file under `.git` (`path` = its folders and name), or `null` when it is absent. */
export async function readGitFile(
  git: DirectoryHandleLike,
  path: readonly string[],
): Promise<Uint8Array | null> {
  let dir = git;
  for (const name of path.slice(0, -1)) {
    try {
      dir = await dir.getDirectoryHandle(name);
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }
  const handle = await fileOrNull(dir, path[path.length - 1] ?? '');
  return handle ? new Uint8Array(await (await handle.getFile()).arrayBuffer()) : null;
}

/**
 * Replaces (or creates) the file in one `createWritable`; a failed write is aborted and rethrown.
 * A file that exists is opened **without** `create` (Chrome 158 refuses `getFileHandle('config',
 * { create: true })` in `.git` with a `SecurityError`, even for the file that is there); `create` is
 * only for a file that is not there yet.
 */
export async function replaceFile(
  dir: DirectoryHandleLike,
  name: string,
  bytes: Uint8Array,
): Promise<void> {
  const handle =
    (await fileOrNull(dir, name)) ?? (await dir.getFileHandle(name, { create: true }));
  const writable = await handle.createWritable();
  try {
    await writable.write(new Blob([bytes as Uint8Array<ArrayBuffer>]));
    await writable.close();
  } catch (error) {
    await writable.abort(error).catch(() => undefined);
    throw error;
  }
}

/**
 * Runs `body` holding `<path>.lock` (`path` = the folders and name under `.git`). `body` checks
 * what the app read before (compare-and-swap) and writes; it returns a refusal as a result. A lock
 * that already exists stops everything with `locked` before anything is created, and is never
 * removed. The app's own lock is removed whatever `body` does; an I/O error still reaches the caller.
 *
 * Chrome (158 and newer) refuses `getFileHandle('<name>.lock', { create: true })` for most names
 * with an extension directly inside a folder named `.git` (a `SecurityError`; `index.lock`,
 * `HEAD.lock`, `ORIG_HEAD.lock`, `packed-refs.lock` and `shallow.lock` pass, and so does any name in
 * a subfolder, such as `refs/heads/x.lock`). Use `withLock` only for those; write any other
 * top-level file with `writeGitFileUnder`, under a lock that is held.
 */
export async function withLock<T>(
  git: DirectoryHandleLike,
  path: readonly string[],
  body: (dir: DirectoryHandleLike, name: string) => Promise<GitWriteResult<T>>,
): Promise<GitWriteResult<T>> {
  const name = path[path.length - 1] ?? '';
  const lockName = `${name}.lock`;
  const dir = await directoryOf(git, path.slice(0, -1));
  if (await fileOrNull(dir, lockName)) {
    const file = [...path.slice(0, -1), lockName].join('/');
    return { ok: false, refusal: { kind: 'locked', file } };
  }
  await dir.getFileHandle(lockName, { create: true });
  try {
    return await body(dir, name);
  } finally {
    await dir.removeEntry(lockName).catch(() => undefined);
  }
}

/** The `lastModified` (ms) of `.git/index`, or `null` when there is none: `indexLastModified` of `compareWorktree`. */
export async function readIndexModified(
  git: DirectoryHandleLike,
): Promise<number | null> {
  const handle = await fileOrNull(git, 'index');
  return handle ? ((await handle.getFile()).lastModified ?? null) : null;
}

/** The checksum (hex) the index file ends with, or `null` when there is no index. */
export async function readIndexChecksum(
  git: DirectoryHandleLike,
): Promise<string | null> {
  const bytes = await readGitFile(git, ['index']);
  return bytes && bytes.length >= 20
    ? bytesToHex(bytes.subarray(bytes.length - 20))
    : null;
}

/**
 * Replaces `.git/index` under `index.lock`, only if its trailing checksum is still
 * `expectedChecksum` (`null`: no index yet); else `index-changed`.
 */
export function writeIndexFile(
  git: DirectoryHandleLike,
  bytes: Uint8Array,
  expectedChecksum: string | null,
): Promise<GitWriteResult> {
  return withLock<void>(git, ['index'], async (dir, name) => {
    if ((await readIndexChecksum(git)) !== expectedChecksum) {
      return { ok: false, refusal: { kind: 'index-changed' } };
    }
    await replaceFile(dir, name, bytes);
    return { ok: true, value: undefined };
  });
}

/**
 * Moves the loose ref `refName` (`refs/heads/x`) to `newHash` under its own lock. `readCurrent`
 * gives the ref's resolved value now (loose or packed; `null` when it does not exist) and must equal
 * `expectedOld`, else `ref-moved`; the caller owns that lookup, packed-refs included.
 */
export function updateRef(
  git: DirectoryHandleLike,
  refName: string,
  expectedOld: string | null,
  newHash: string,
  readCurrent: () => Promise<string | null>,
): Promise<GitWriteResult> {
  return withLock<void>(git, refName.split('/'), async (dir, name) => {
    if ((await readCurrent()) !== expectedOld) {
      return { ok: false, refusal: { kind: 'ref-moved', ref: refName } };
    }
    await replaceFile(dir, name, new TextEncoder().encode(`${newHash}\n`));
    return { ok: true, value: undefined };
  });
}

/**
 * Writes a top-level `.git` file (`MERGE_HEAD`, `MERGE_MSG`, `MERGE_MODE`, `ORIG_HEAD`) **without
 * creating its own `<name>.lock`**, which Chrome refuses for most of these names (GWF3, H1; see
 * `withLock`). The caller must hold `index.lock` (`withLock(git, ['index'], ...)`), which already
 * excludes every git command that matters (`merge`, `commit`, `add`, `reset`). A `<name>.lock`
 * created by a terminal git is read, never created or removed: the write stops with `locked` and
 * leaves it alone. The swap is atomic (`createWritable` replaces the file on `close`), so the disk
 * holds the old content or the new one. The residual window is a git process creating `<name>.lock`
 * between that check and `close`, the one the File System Access API always leaves (no exclusive
 * create).
 */
export async function writeGitFileUnder(
  git: DirectoryHandleLike,
  path: readonly string[],
  bytes: Uint8Array,
): Promise<GitWriteResult> {
  const name = path[path.length - 1] ?? '';
  const dir = await directoryOf(git, path.slice(0, -1));
  if (await fileOrNull(dir, `${name}.lock`)) {
    const file = [...path.slice(0, -1), `${name}.lock`].join('/');
    return { ok: false, refusal: { kind: 'locked', file } };
  }
  await replaceFile(dir, name, bytes);
  return { ok: true, value: undefined };
}

/**
 * Writes `.git/config` (decision 21 of stage #5063) **without creating `config.lock`**, which Chrome
 * refuses directly in `.git` (GWF3, see `withLock`). The caller holds `index.lock`; a `config.lock`
 * that exists (a terminal git is editing the file) stops the write with `locked` and is never
 * removed. Compare-and-swap on the bytes the caller read (`null`: no file): a config that changed
 * since refuses `ref-moved` for `config`. The swap is atomic, as in `writeGitFileUnder`.
 */
export async function writeConfigUnder(
  git: DirectoryHandleLike,
  expected: Uint8Array | null,
  bytes: Uint8Array,
): Promise<GitWriteResult> {
  if (await fileOrNull(git, 'config.lock')) {
    return { ok: false, refusal: { kind: 'locked', file: 'config.lock' } };
  }
  const current = await readGitFile(git, ['config']);
  const same =
    current === null || expected === null
      ? current === expected
      : current.length === expected.length && current.every((b, i) => b === expected[i]);
  if (!same) return { ok: false, refusal: { kind: 'ref-moved', ref: 'config' } };
  return writeGitFileUnder(git, ['config'], bytes);
}
