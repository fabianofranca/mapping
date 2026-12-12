import type { DirectoryHandleLike } from '../folder';
import type { GitWriteResult } from './errors';
import { readGitFile, replaceFile, withLock } from './gitFiles';
import { parsePackedRefs, type GitHead } from './repo';

/**
 * Writing refs and the reflog (decision 11 of stage #4763). A branch is a loose ref, which wins over
 * `packed-refs` as git reads it; `HEAD` is written as `ref: refs/heads/<name>`. Each write goes
 * through `gitFiles.ts` (the lock, the compare-and-swap, the atomic replace) and reads what it
 * compares fresh from the disk, never from a reader's memoized `packed-refs`.
 */

const HASH_RE = /^[0-9a-f]{40}$/;
const ZERO_HASH = '0'.repeat(40);
const decoder = new TextDecoder();
const encoder = new TextEncoder();

export interface RefIdentity {
  readonly name: string;
  readonly email: string;
}

/** A moment as the reflog writes it: seconds since the epoch, and the offset east of UTC in minutes. */
export interface RefClock {
  readonly seconds: number;
  readonly offsetMinutes: number;
}

export interface RefWriteOptions {
  readonly identity: RefIdentity;
  /** `core.logAllRefUpdates` (`ConfigSettings.logAllRefUpdates`): `false` writes no new reflog. */
  readonly logAllRefUpdates: boolean | 'always' | null;
  /** The clock, for tests; defaults to now, with this device's offset. */
  readonly now?: () => RefClock;
}

function systemClock(): RefClock {
  const now = new Date();
  return {
    seconds: Math.floor(now.getTime() / 1000),
    offsetMinutes: -now.getTimezoneOffset(),
  };
}

/** `+hhmm` / `-hhmm`. */
export function offsetText(minutes: number): string {
  const abs = Math.abs(minutes);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${minutes < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`;
}

/** The identity as git writes it: no `<`, `>` or line breaks (and no tabs), trimmed. */
function clean(text: string): string {
  return text.replace(/[<>\n\r\t]/g, '').trim();
}

/** One reflog line, as git writes it: `<old> <new> <name> <<email>> <seconds> <±hhmm>\t<message>\n`. */
export function reflogLine(
  oldHash: string | null,
  newHash: string,
  options: RefWriteOptions,
  message: string,
): string {
  const clock = (options.now ?? systemClock)();
  const name = clean(options.identity.name);
  const email = clean(options.identity.email);
  return `${oldHash ?? ZERO_HASH} ${newHash} ${name} <${email}> ${clock.seconds} ${offsetText(clock.offsetMinutes)}\t${message}\n`;
}

async function readText(
  git: DirectoryHandleLike,
  path: readonly string[],
): Promise<string | null> {
  const bytes = await readGitFile(git, path);
  return bytes ? decoder.decode(bytes) : null;
}

/**
 * The commit a ref points to, read from the disk now: the loose file, else `packed-refs`. `null`
 * when the ref does not exist. A symbolic ref is followed.
 */
export async function readRefFresh(
  git: DirectoryHandleLike,
  refName: string,
): Promise<string | null> {
  let current = refName;
  for (let hop = 0; hop < 5; hop++) {
    const text = (await readText(git, current.split('/')))?.trim();
    if (text === undefined) {
      const packed = parsePackedRefs(await readText(git, ['packed-refs']));
      return packed.get(current) ?? null;
    }
    if (!text.startsWith('ref: ')) return HASH_RE.test(text) ? text : null;
    current = text.slice(5).trim();
  }
  return null;
}

/** `HEAD` as it is on the disk now: the branch it names (`null` when detached) and its commit. */
export async function readHeadFresh(git: DirectoryHandleLike): Promise<GitHead> {
  const text = ((await readText(git, ['HEAD'])) ?? '').trim();
  if (text.startsWith('ref: ')) {
    const ref = text.slice(5).trim();
    return { ref, hash: await readRefFresh(git, ref) };
  }
  return { ref: null, hash: HASH_RE.test(text) ? text : null };
}

/** Does this write keep a reflog for a ref whose log file does (not) exist yet? */
function keepsLog(options: RefWriteOptions, exists: boolean): boolean {
  return exists || options.logAllRefUpdates !== false;
}

/**
 * Appends `line` to `logs/<ref>`, only when git would: the file exists, or `core.logAllRefUpdates`
 * is not `false`. Runs while the caller holds the ref's own lock, as git does.
 */
async function appendReflog(
  git: DirectoryHandleLike,
  ref: string,
  line: string,
  options: RefWriteOptions,
): Promise<void> {
  const path = ['logs', ...ref.split('/')];
  const before = await readGitFile(git, path);
  if (!keepsLog(options, before !== null)) return;
  const old = before ?? new Uint8Array();
  const bytes = new Uint8Array(old.length + encoder.encode(line).length);
  bytes.set(old);
  bytes.set(encoder.encode(line), old.length);
  // The ref's lock is already ours: the log is a plain replace under it.
  let dir = git;
  for (const part of path.slice(0, -1)) {
    dir = await dir.getDirectoryHandle(part, { create: true });
  }
  await replaceFile(dir, path[path.length - 1] ?? '', bytes);
}

export interface CreateBranchRequest {
  /** The branch's short name (`feature/x`). */
  readonly name: string;
  /** The commit it starts at. */
  readonly hash: string;
  /** What the reflog says it was created from: `HEAD`, or the commit as given. */
  readonly start: string;
  /**
   * The `HEAD` the app read, when `HEAD` is to move to the new branch (`null`: it stays). Checked
   * again under `HEAD`'s own lock; `HEAD` that no longer is this refuses `ref-moved`.
   */
  readonly switchFrom: GitHead | null;
  readonly options: RefWriteOptions;
}

/** Is `HEAD` on the disk what the app read? */
async function headIs(git: DirectoryHandleLike, read: GitHead): Promise<boolean> {
  const now = await readHeadFresh(git);
  return now.ref === read.ref && now.hash === read.hash;
}

/**
 * A folder where the branch's file goes: git leaves `refs/heads/feature/` behind once `feature/x` is
 * deleted. Empty (recursively) it is removed, as git does; one that holds a ref refuses `ref-moved`.
 */
async function clearEmptyFolder(
  git: DirectoryHandleLike,
  refName: string,
): Promise<GitWriteResult | null> {
  const path = refName.split('/');
  let parent = git;
  for (const part of path.slice(0, -1)) {
    try {
      parent = await parent.getDirectoryHandle(part);
    } catch {
      return null;
    }
  }
  const last = path[path.length - 1] ?? '';
  let folder: DirectoryHandleLike;
  try {
    folder = await parent.getDirectoryHandle(last);
  } catch {
    return null;
  }
  if (!(await isEmptyTree(folder))) {
    return { ok: false, refusal: { kind: 'ref-moved', ref: refName } };
  }
  await parent.removeEntry(last, { recursive: true });
  return null;
}

/** No file anywhere below: only (nested) empty folders. */
async function isEmptyTree(dir: DirectoryHandleLike): Promise<boolean> {
  for await (const entry of dir.values()) {
    if (entry.kind === 'file') return false;
    if (!(await isEmptyTree(entry))) return false;
  }
  return true;
}

/** Writes the branch's file and reflog under its own lock; the name must be free. */
async function writeBranch(
  git: DirectoryHandleLike,
  request: CreateBranchRequest,
): Promise<GitWriteResult> {
  const { name, hash, start, options } = request;
  const refName = `refs/heads/${name}`;
  const blocked = await clearEmptyFolder(git, refName);
  if (blocked) return blocked;
  return withLock<void>(git, refName.split('/'), async (dir, file) => {
    if ((await readRefFresh(git, refName)) !== null) {
      return { ok: false, refusal: { kind: 'ref-moved', ref: refName } };
    }
    await replaceFile(dir, file, encoder.encode(`${hash}\n`));
    try {
      await appendReflog(
        git,
        refName,
        reflogLine(null, hash, options, `branch: Created from ${start}`),
        options,
      );
    } catch (error) {
      // No half-made branch: the ref is not there without its reflog line. The lock is still ours.
      await dir.removeEntry(file).catch(() => undefined);
      throw error;
    }
    return { ok: true, value: undefined };
  });
}

/**
 * Creates `refs/heads/<name>` at `hash` (it must not exist, loose or packed: else `ref-moved`) with
 * its reflog line `branch: Created from <start>`; with `switchFrom`, then points `HEAD` at it with
 * `checkout: moving from <old> to <new>` in `logs/HEAD`. Only `HEAD` and the ref change: the index and
 * the working tree stay. With the switch, `HEAD.lock` is taken first and `HEAD` is checked under it,
 * so every refusal (HEAD locked or moved, the branch there, its own lock) comes before any write.
 */
export async function createBranch(
  git: DirectoryHandleLike,
  request: CreateBranchRequest,
): Promise<GitWriteResult> {
  const { switchFrom } = request;
  if (!switchFrom) return writeBranch(git, request);
  return withLock<void>(git, ['HEAD'], async (dir, file) => {
    if (!(await headIs(git, switchFrom))) {
      return { ok: false, refusal: { kind: 'ref-moved', ref: 'HEAD' } };
    }
    const created = await writeBranch(git, request);
    if (!created.ok) return created;
    await attachHead(dir, file, git, request, switchFrom);
    return { ok: true, value: undefined };
  });
}

/** Points `HEAD` at the new branch (the caller holds `HEAD.lock` and checked `from`). */
async function attachHead(
  dir: DirectoryHandleLike,
  file: string,
  git: DirectoryHandleLike,
  request: Pick<CreateBranchRequest, 'name' | 'hash' | 'options'>,
  from: GitHead,
): Promise<void> {
  const { name, hash, options } = request;
  await replaceFile(dir, file, encoder.encode(`ref: refs/heads/${name}\n`));
  const oldName = from.ref ? from.ref.replace(/^refs\/heads\//, '') : (from.hash ?? hash);
  await appendReflog(
    git,
    'HEAD',
    reflogLine(
      from.hash ?? hash,
      hash,
      options,
      `checkout: moving from ${oldName} to ${name}`,
    ),
    options,
  );
}

export interface SwitchHeadRequest {
  /** The local branch `HEAD` is to name (`feature/x`). */
  readonly name: string;
  /** The commit that branch is at: the `new` of `logs/HEAD`'s line. */
  readonly hash: string;
  /** The `HEAD` the app read; `HEAD` that no longer is this refuses `ref-moved`. */
  readonly from: GitHead;
  readonly options: RefWriteOptions;
}

/**
 * Points `HEAD` at `refs/heads/<name>` under `HEAD.lock` (a lock that exists refuses `locked`), with
 * a compare-and-swap on the `HEAD` the app read and `checkout: moving from <old> to <new>` in
 * `logs/HEAD`, as `git switch` does. The branch's own reflog does not change, as in git.
 */
export async function switchHead(
  git: DirectoryHandleLike,
  request: SwitchHeadRequest,
): Promise<GitWriteResult> {
  return withLock<void>(git, ['HEAD'], async (dir, file) => {
    if (!(await headIs(git, request.from))) {
      return { ok: false, refusal: { kind: 'ref-moved', ref: 'HEAD' } };
    }
    await attachHead(
      dir,
      file,
      git,
      { name: request.name, hash: request.hash, options: request.options },
      request.from,
    );
    return { ok: true, value: undefined };
  });
}

/**
 * Moves an existing branch (`refs/heads/x`) to `newHash` if it still is `expectedOld`, with its
 * reflog line (and `logs/HEAD`'s when `HEAD` is on it): the commit and merge writes of GW3 and GW4.
 * `HEAD.lock` is taken first and `HEAD` is read under it, so a terminal `git checkout` cannot change
 * which branch `HEAD` is on between that read and the `logs/HEAD` append; a `HEAD.lock` that exists
 * refuses `locked` before anything is written.
 */
export async function moveBranch(
  git: DirectoryHandleLike,
  refName: string,
  expectedOld: string | null,
  newHash: string,
  message: string,
  options: RefWriteOptions,
): Promise<GitWriteResult> {
  const line = reflogLine(expectedOld, newHash, options, message);
  // HEAD.lock first, then HEAD: a terminal `git checkout` cannot change it between the read and the
  // `logs/HEAD` decision. A `HEAD.lock` that exists refuses `locked`, even for a branch HEAD is not on
  // (git's own lock protocol for a write that may go through `HEAD`).
  return withLock<void>(git, ['HEAD'], async () => {
    const onBranch = (await readHeadFresh(git)).ref === refName;
    return moveLocked(git, refName, expectedOld, newHash, line, options, onBranch);
  });
}

async function moveLocked(
  git: DirectoryHandleLike,
  refName: string,
  expectedOld: string | null,
  newHash: string,
  line: string,
  options: RefWriteOptions,
  logHead: boolean,
): Promise<GitWriteResult> {
  return withLock<void>(git, refName.split('/'), async (dir, file) => {
    if ((await readRefFresh(git, refName)) !== expectedOld) {
      return { ok: false, refusal: { kind: 'ref-moved', ref: refName } };
    }
    await replaceFile(dir, file, encoder.encode(`${newHash}\n`));
    await appendReflog(git, refName, line, options);
    if (logHead) await appendReflog(git, 'HEAD', line, options);
    return { ok: true, value: undefined };
  });
}

// ------------------------------------------------------------------------------------------- delete

/** A folder with no entry at all. */
async function isEmpty(dir: DirectoryHandleLike): Promise<boolean> {
  for await (const entry of dir.values()) {
    void entry;
    return false;
  }
  return true;
}

/** Removes the folders below `base` that a delete left with no entry at all, deepest first (`base` stays). */
async function pruneFolders(
  git: DirectoryHandleLike,
  base: readonly string[],
  below: readonly string[],
): Promise<void> {
  for (let depth = below.length; depth > 0; depth--) {
    let parent = git;
    try {
      for (const part of [...base, ...below.slice(0, depth - 1)]) {
        parent = await parent.getDirectoryHandle(part);
      }
      const name = below[depth - 1] ?? '';
      const folder = await parent.getDirectoryHandle(name);
      if (!(await isEmpty(folder))) return;
      await parent.removeEntry(name);
    } catch {
      return;
    }
  }
}

/** `packed-refs` without the line of `refName` (and its `^` peel line); `null` when it has none. */
function withoutPackedRef(text: string, refName: string): string | null {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => line.slice(41) === refName && line[40] === ' ');
  if (at < 0) return null;
  const peel = lines[at + 1]?.startsWith('^') === true ? 2 : 1;
  lines.splice(at, peel);
  return lines.join('\n');
}

/** Removes the `refName` line from `packed-refs` under `packed-refs.lock`, every other byte kept. */
async function unpackRef(
  git: DirectoryHandleLike,
  refName: string,
): Promise<GitWriteResult> {
  const read = await readText(git, ['packed-refs']);
  if (read === null || withoutPackedRef(read, refName) === null) {
    return { ok: true, value: undefined };
  }
  return withLock<void>(git, ['packed-refs'], async (dir, file) => {
    const current = await readText(git, ['packed-refs']);
    const next = current === null ? null : withoutPackedRef(current, refName);
    if (next !== null) await replaceFile(dir, file, encoder.encode(next));
    return { ok: true, value: undefined };
  });
}

async function removeIfPresent(dir: DirectoryHandleLike, name: string): Promise<void> {
  try {
    await dir.removeEntry(name);
  } catch (error) {
    const kind = (error as { name?: string } | null)?.name;
    if (kind !== 'NotFoundError' && kind !== 'TypeMismatchError') throw error;
  }
}

/** The folder of `path` under `.git` (all but its last part), `null` when it is missing. */
async function parentFolder(
  git: DirectoryHandleLike,
  path: readonly string[],
): Promise<DirectoryHandleLike | null> {
  let dir = git;
  for (const part of path.slice(0, -1)) {
    try {
      dir = await dir.getDirectoryHandle(part);
    } catch {
      return null;
    }
  }
  return dir;
}

/**
 * Deletes `refName` (`refs/heads/x`) as `git branch -D` does (decision 23 of stage #5063): the loose
 * file under its own lock (`<ref>.lock`, which exists refuses `locked`), its line in `packed-refs`
 * under `packed-refs.lock`, the branch's reflog, and the folders that stay empty (`refs/heads` and
 * `logs/refs/heads` themselves stay). The ref must still be `expected`, else `ref-moved`. A remote
 * is never touched. The caller holds `index.lock` when it also edits `.git/config`.
 */
export async function deleteRef(
  git: DirectoryHandleLike,
  refName: string,
  expected: string,
): Promise<GitWriteResult> {
  const path = refName.split('/');
  const removed = await withLock<void>(git, path, async (dir, file) => {
    if ((await readRefFresh(git, refName)) !== expected) {
      return { ok: false, refusal: { kind: 'ref-moved', ref: refName } };
    }
    // Packed first, as git does: a crash between the two leaves the loose ref, never a stale packed one.
    const unpacked = await unpackRef(git, refName);
    if (!unpacked.ok) return unpacked;
    await removeIfPresent(dir, file);
    return { ok: true, value: undefined };
  });
  if (!removed.ok) return removed;
  const logPath = ['logs', ...path];
  const logDir = await parentFolder(git, logPath);
  if (logDir) await removeIfPresent(logDir, path[path.length - 1] ?? '');
  const heads = ['refs', 'heads'];
  if (path.slice(0, 2).join('/') === heads.join('/')) {
    await pruneFolders(git, heads, path.slice(2, -1));
    await pruneFolders(git, ['logs', ...heads], path.slice(2, -1));
  }
  return { ok: true, value: undefined };
}
