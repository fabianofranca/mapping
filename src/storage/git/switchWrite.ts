import type { DirectoryHandleLike } from '../folder';
import type { AttrSource } from './attributes';
import type { GitWriteRefusal, GitWriteResult } from './errors';
import { GitFormatError } from './errors';
import {
  readGitFile,
  readIndexChecksum,
  replaceFile,
  withLock,
  writeConfigUnder,
  writeGitFileUnder,
} from './gitFiles';
import {
  findEntries,
  makeEntry,
  removeEntries,
  setEntries,
  type GitIndex,
  type GitIndexEntry,
} from './gitIndex';
import { sha1 as nativeSha1 } from './hash';
import { decodeConfig, parseGitConfig, trackingMerge, withBranchSection } from './config';
import {
  bestEffort,
  entryAt,
  firstUnsafe,
  indexTime,
  inspect,
  lockedFile,
  parseMode,
  readSmall,
  refused,
  sameBytes,
  writeIndexUnderLock,
  type WriteTools,
} from './mergeWrite';
import type { GitTreeEntry } from './objects';
import {
  createBranch,
  readHeadFresh,
  readRefFresh,
  switchHead,
  type RefWriteOptions,
} from './refs';
import type { GitHead } from './repo';
import { requireBorn, type RepoWriteState } from './repoState';
import type { SwitchPlan, UncommittedChange } from './switchPlan';
import type { TakenPath } from './treeMerge';
import {
  checkAttributePaths,
  checkWritePaths,
  compareWorktree,
  loadAttributeSources,
  MAX_FILE_BYTES,
  type WorktreeStatus,
} from './worktree';
import { dropFile, fileAt, folderAt, putFile } from './worktreeWrite';

/**
 * The switch write (decisions 4, 6, 14, 20 and 21 of stage #5063): what `git switch <branch>` leaves,
 * for a plan `planSwitch` made. Typed refusals never throw and write nothing; a corrupt object or an
 * I/O error throws, after a best-effort rollback.
 *
 * The order, under the app's `index.lock` for the whole write:
 *
 * 1. the recheck: `HEAD` (branch and hash), the index checksum, the status of every path the plan
 *    read and the files in the way; any difference refuses (`ref-moved`, `index-changed`,
 *    `in-the-way`) before anything is written;
 * 2. the working tree: the target's blobs written and the removed paths deleted (with the folders
 *    left empty); with Discard, every other changed tracked path goes back to `HEAD`'s content;
 * 3. the index: the switched paths at stage 0 with their new stat (and the Discard ones as `HEAD`
 *    has them);
 * 4. a remote-only branch: the branch ref (`createBranch`, no switch), then its `[branch]` section;
 * 5. `HEAD`, last, by `switchHead`: `ref: refs/heads/<name>` under `HEAD.lock`, compare-and-swap,
 *    `checkout: moving from <old> to <new>` in `logs/HEAD`.
 *
 * Every state between two steps is one `git status` reads: until step 5 `HEAD` is where it was and
 * the changes show as changes. A step that throws is rolled back; a crash leaves the state it was in.
 */

/** How uncommitted changes are treated: none exist, they are carried over, or they are dropped. */
export type SwitchMode = 'clean' | 'take-along' | 'discard';

/** The steps a write goes through; the test hooks see each one done. */
export type SwitchWriteStep = 'worktree' | 'index' | 'branch' | 'config' | 'head';

export interface SwitchWriteTarget {
  /** The local branch `HEAD` is to name. */
  readonly branch: string;
  /** Its commit (for a remote-only branch, the remote-tracking ref's). */
  readonly commit: string;
  /** The remote of a remote-only branch: the local branch is created from `<remote>/<branch>`. */
  readonly remote: string | null;
}

export interface SwitchWriteRequest extends Omit<WriteTools, 'afterStep'> {
  readonly root: DirectoryHandleLike;
  readonly plan: SwitchPlan;
  readonly mode: SwitchMode;
  readonly target: SwitchWriteTarget;
  /** The `HEAD` the plan was made against; another one is `ref-moved`. */
  readonly head: GitHead;
  /** The checksum of the index the plan was made against (`null`: none); another is `index-changed`. */
  readonly indexChecksum: string | null;
  readonly options: RefWriteOptions;
  /** Called after each working-tree path: the progress line (`n of N files`). */
  readonly onProgress?: (done: number, total: number) => void;
  /** Test hook: called after each step; one that throws stands for a crash (nothing is rolled back). */
  readonly afterStep?: (step: SwitchWriteStep) => void | Promise<void>;
  /** Test hook: a failure injected after a step, rolled back like any I/O error. */
  readonly injectFailure?: (step: SwitchWriteStep) => void | Promise<void>;
}

export interface SwitchWritten {
  /** The new index file's checksum. */
  readonly indexChecksum: string;
  /** The working-tree paths written, removed or restored. */
  readonly paths: readonly string[];
}

// ---- checks ------------------------------------------------------------------------------------

/** A tracked path the Discard sends back to `HEAD`: what `HEAD` has there (`null`: nothing, it goes). */
interface Restore {
  readonly path: string;
  readonly entry: GitTreeEntry | null;
}

interface SwitchReady {
  readonly state: RepoWriteState;
  readonly index: GitIndex;
  readonly git: DirectoryHandleLike;
  readonly restores: readonly Restore[];
  /** `merge` of the new branch's section (remote-only), else `null`. */
  readonly merge: string | null;
}

const asBlobEntry = (entry: GitTreeEntry | null): GitTreeEntry | null =>
  entry && entry.type === 'blob' ? entry : null;

/** What the plan and the choice say about the paths, before any disk read: the typed refusals. */
function checkChoice(request: SwitchWriteRequest): GitWriteRefusal | null {
  const { plan, mode } = request;
  if (plan.inTheWay.length > 0) return refused('in-the-way', plan.inTheWay[0]).refusal;
  if (mode === 'clean' && plan.uncommitted.length > 0) return { kind: 'index-changed' };
  if (mode === 'take-along' && plan.blocking.length > 0) {
    return refused('in-the-way', plan.blocking[0]?.path).refusal;
  }
  const unsafe = firstUnsafe([
    ...plan.paths.map((t) => t.path),
    ...plan.uncommitted.map((c) => c.path),
  ]);
  return unsafe === null ? null : refused('unsafe-path', unsafe).refusal;
}

/** `HEAD`, the index and the repository's state against what the plan read. */
function checkState(
  request: SwitchWriteRequest,
  state: RepoWriteState,
): GitWriteRefusal | null {
  if (state.merge !== null) return refused('merge-in-progress').refusal;
  const unborn = requireBorn(state);
  if (unborn) return unborn;
  const { head, target } = request;
  if (state.head.ref !== head.ref || state.head.hash !== head.hash) {
    return { kind: 'ref-moved', ref: state.head.ref ?? 'HEAD' };
  }
  if (head.ref === `refs/heads/${target.branch}`)
    return refused('current-branch').refusal;
  if (!state.index) return refused('missing-index').refusal;
  if (state.index.checksum !== request.indexChecksum) return { kind: 'index-changed' };
  if (state.index.entries.some((entry) => entry.stage !== 0)) {
    return refused('unmerged').refusal;
  }
  return null;
}

async function readConfigText(git: DirectoryHandleLike): Promise<string> {
  return new TextDecoder().decode(
    (await readGitFile(git, ['config'])) ?? new Uint8Array(),
  );
}

/** The locks the write needs, and the remote-only branch's name, ref and refspec. */
async function checkRefs(
  request: SwitchWriteRequest,
  git: DirectoryHandleLike,
): Promise<GitWriteResult<string | null>> {
  const { target } = request;
  const lock = await lockedFile(
    git,
    target.remote === null ? ['HEAD'] : ['HEAD', 'config'],
  );
  if (lock) return { ok: false, refusal: lock };
  if (target.remote === null) return { ok: true, value: null };
  const branchRef = `refs/heads/${target.branch}`;
  if ((await readRefFresh(git, branchRef)) !== null) {
    return { ok: false, refusal: { kind: 'ref-moved', ref: branchRef } };
  }
  const nameParts = target.branch.split('/');
  const lockName = `${nameParts.pop() ?? ''}.lock`;
  if ((await readGitFile(git, ['refs', 'heads', ...nameParts, lockName])) !== null) {
    return { ok: false, refusal: { kind: 'locked', file: `${branchRef}.lock` } };
  }
  const remoteRef = `refs/remotes/${target.remote}/${target.branch}`;
  if ((await readRefFresh(git, remoteRef)) !== target.commit) {
    return { ok: false, refusal: { kind: 'ref-moved', ref: remoteRef } };
  }
  const configText = await readConfigText(git);
  const merge = trackingMerge(parseGitConfig(configText), target.remote, target.branch);
  if (merge === null) return refused('tracking-refspec');
  return { ok: true, value: merge };
}

/** The refusal for a path Discard would write back as a plain file but is not one (decision 8). */
async function unrestorable(
  request: SwitchWriteRequest,
  state: RepoWriteState,
  path: string,
  entry: GitTreeEntry | null,
  cache: Map<string, AttrSource | null>,
): Promise<GitWriteRefusal | null> {
  if (entry === null) return null;
  const mode = checkWritePaths([{ path, mode: entry.mode }], state.config.fileMode);
  if (mode) return mode;
  const sources = await loadAttributeSources(
    request.root,
    state.repo.gitDir,
    path,
    cache,
  );
  return checkAttributePaths([path], sources);
}

async function restoresFor(
  request: SwitchWriteRequest,
  state: RepoWriteState,
): Promise<GitWriteResult<Restore[]>> {
  if (request.mode !== 'discard') return { ok: true, value: [] };
  const written = new Set(request.plan.paths.map((t) => t.path));
  const restores: Restore[] = [];
  const attrCache = new Map<string, AttrSource | null>();
  for (const { path } of request.plan.uncommitted) {
    if (written.has(path)) continue;
    const entry = await entryAt(state.repo, request.head.hash as string, path);
    // A gitlink or a folder at the path is not a file the app can put back.
    if (entry !== null && entry.type !== 'blob') return refused('submodule', path);
    // Put back as a plain file: a symlink, an executable or a filtered path would lose what it is.
    const bad = await unrestorable(request, state, path, entry, attrCache);
    if (bad) return { ok: false, refusal: bad };
    restores.push({ path, entry });
  }
  return { ok: true, value: restores };
}

async function checkSizes(
  state: RepoWriteState,
  hashes: readonly { path: string; hash: string }[],
): Promise<GitWriteRefusal | null> {
  for (const { path, hash } of hashes) {
    if ((await state.repo.readSmallBlob(hash, MAX_FILE_BYTES)) === 'large') {
      return refused('too-large', path).refusal;
    }
  }
  return null;
}

async function checkReady(
  request: SwitchWriteRequest,
): Promise<GitWriteResult<SwitchReady>> {
  const choice = checkChoice(request);
  if (choice) return { ok: false, refusal: choice };
  const inspected = await inspect({
    root: request.root,
    ...(request.inflate ? { inflate: request.inflate } : {}),
    ...(request.sha1 ? { sha1: request.sha1 } : {}),
  });
  if (!inspected.ok) return inspected;
  const state = inspected.value;
  const refusal = checkState(request, state);
  if (refusal) return { ok: false, refusal };
  const git = state.repo.gitDir;
  const refs = await checkRefs(request, git);
  if (!refs.ok) return refs;
  const restored = await restoresFor(request, state);
  if (!restored.ok) return restored;
  const restores = restored.value;
  const sized = await checkSizes(state, [
    ...request.plan.paths.flatMap((t) =>
      t.hash ? [{ path: t.path, hash: t.hash }] : [],
    ),
    ...restores.flatMap((r) => (r.entry ? [{ path: r.path, hash: r.entry.hash }] : [])),
  ]);
  if (sized) return { ok: false, refusal: sized };
  return {
    ok: true,
    value: { state, index: state.index as GitIndex, git, restores, merge: refs.value },
  };
}

// ---- the recheck under the lock ----------------------------------------------------------------

/** What the plan said each tracked path's working file is, to compare with the disk now. */
function expectedStatuses(request: SwitchWriteRequest): Map<string, WorktreeStatus> {
  const expected = new Map<string, WorktreeStatus>();
  const known = new Map<string, UncommittedChange>(
    request.plan.uncommitted.map((c) => [c.path, c]),
  );
  for (const t of request.plan.paths) {
    if (t.change !== 'add') expected.set(t.path, known.get(t.path)?.worktree ?? 'clean');
  }
  for (const c of request.plan.uncommitted) expected.set(c.path, c.worktree ?? 'clean');
  return expected;
}

/** The target adds a path where the disk now has a file or a folder and the index has no entry. */
async function addedInTheWay(
  request: SwitchWriteRequest,
  index: GitIndex,
): Promise<string | null> {
  for (const t of request.plan.paths) {
    if (t.change !== 'add' || findEntries(index, t.path).length > 0) continue;
    const parts = t.path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const ancestor = parts.slice(0, i).join('/');
      if ((await fileAt(request.root, ancestor)) !== null) return ancestor;
    }
    const file = await fileAt(request.root, t.path);
    const folder = await folderAt(request.root, parts, false);
    if (file !== null || folder !== null) return t.path;
  }
  return null;
}

/**
 * The target is what the plan read: a local branch still at its commit, or a remote-only one whose
 * remote-tracking ref has not moved, whose local name is still free and whose refspec still maps it.
 */
async function recheckTarget(
  request: SwitchWriteRequest,
  ready: SwitchReady,
): Promise<GitWriteRefusal | null> {
  const { target } = request;
  const { git } = ready;
  const own = `refs/heads/${target.branch}`;
  const ownTip = await readRefFresh(git, own);
  if (target.remote === null) {
    return ownTip === target.commit ? null : { kind: 'ref-moved', ref: own };
  }
  const remoteRef = `refs/remotes/${target.remote}/${target.branch}`;
  if (ownTip !== null) return { kind: 'ref-moved', ref: own };
  if ((await readRefFresh(git, remoteRef)) !== target.commit) {
    return { kind: 'ref-moved', ref: remoteRef };
  }
  const config = parseGitConfig(await readConfigText(git));
  return trackingMerge(config, target.remote, target.branch) === ready.merge
    ? null
    : refused('tracking-refspec').refusal;
}

/** HEAD, the index and the working files are what the plan read, or a refusal. */
async function recheck(
  request: SwitchWriteRequest,
  ready: SwitchReady,
): Promise<GitWriteRefusal | null> {
  const { git } = ready;
  if ((await readIndexChecksum(git)) !== request.indexChecksum) {
    return { kind: 'index-changed' };
  }
  const head = await readHeadFresh(git);
  if (head.ref !== request.head.ref || head.hash !== request.head.hash) {
    return { kind: 'ref-moved', ref: head.ref ?? 'HEAD' };
  }
  const target = await recheckTarget(request, ready);
  if (target) return target;
  return recheckFiles(request, ready);
}

/** The working files and the paths the target adds, against what the plan saw. */
async function recheckFiles(
  request: SwitchWriteRequest,
  ready: SwitchReady,
): Promise<GitWriteRefusal | null> {
  const expected = expectedStatuses(request);
  const compared = await compareWorktree(
    request.root,
    ready.index,
    [...expected.keys()],
    {
      ...(await indexTime(ready.git)),
      ...(request.sha1 ? { sha1: request.sha1 } : {}),
    },
  );
  if (!compared.ok) return compared.refusal;
  for (const [path, status] of compared.value) {
    if (status !== expected.get(path)) return { kind: 'index-changed' };
  }
  const blocked = await addedInTheWay(request, ready.index);
  return blocked === null ? null : refused('in-the-way', blocked).refusal;
}

// ---- the writes --------------------------------------------------------------------------------

/** What the rollback needs: the bytes of the `.git` files the write changes and the working files it overwrites. */
interface SwitchUndo {
  readonly index: Uint8Array | null;
  readonly head: Uint8Array | null;
  readonly headLog: Uint8Array | null;
  readonly config: Uint8Array | null;
  /** The working files of the changed tracked paths as the person left them (`null`: gone). */
  readonly originals: Map<string, Uint8Array | null>;
  /** Written by the steps, for the rollback to undo. */
  state: {
    indexWritten: boolean;
    branchCreated: boolean;
    configWritten: boolean;
    headWritten: boolean;
    touched: string[];
  };
}

async function readOriginal(
  root: DirectoryHandleLike,
  path: string,
): Promise<Uint8Array | null> {
  const file = await fileAt(root, path);
  return file === null ? null : new Uint8Array(await file.arrayBuffer());
}

async function backup(
  request: SwitchWriteRequest,
  ready: SwitchReady,
): Promise<SwitchUndo> {
  const { git } = ready;
  const originals = new Map<string, Uint8Array | null>();
  for (const { path } of request.plan.uncommitted) {
    originals.set(path, await readOriginal(request.root, path));
  }
  return {
    index: await readGitFile(git, ['index']),
    head: await readGitFile(git, ['HEAD']),
    headLog: await readGitFile(git, ['logs', 'HEAD']),
    config: await readGitFile(git, ['config']),
    originals,
    state: {
      indexWritten: false,
      branchCreated: false,
      configWritten: false,
      headWritten: false,
      touched: [],
    },
  };
}

interface Written {
  readonly entries: GitIndexEntry[];
  readonly removed: string[];
}

const entryFor = (
  path: string,
  mode: string,
  hash: string,
  stat: { size: number; lastModified: number },
): GitIndexEntry => makeEntry({ path, mode: parseMode(mode), hash, ...stat });

/** Writes the target's files and removes the ones it lacks; then, with Discard, restores `HEAD`'s. */
async function writeWorktree(
  request: SwitchWriteRequest,
  ready: SwitchReady,
  undo: SwitchUndo,
): Promise<Written> {
  const { plan, root } = request;
  const total = plan.paths.length + ready.restores.length;
  const written: Written = { entries: [], removed: [] };
  let done = 0;
  // A path is noted before it is changed: one that fails half way is still put back.
  const tick = (): void => request.onProgress?.(++done, total);
  for (const t of plan.paths) {
    undo.state.touched.push(t.path);
    await writeTaken(request, ready, t, written, tick);
  }
  for (const { path, entry } of ready.restores) {
    undo.state.touched.push(path);
    if (entry === null) {
      await dropFile(root, path);
      written.removed.push(path);
    } else {
      const bytes = await readBlob(ready, entry.hash, path);
      written.entries.push(
        entryFor(path, entry.mode, entry.hash, await putFile(root, path, bytes)),
      );
    }
    tick();
  }
  return written;
}

async function readBlob(
  ready: SwitchReady,
  hash: string,
  path: string,
): Promise<Uint8Array> {
  const bytes = await readSmall(ready.state.repo, hash, path);
  if (bytes === 'large') throw new GitFormatError(`File too large: ${path}`);
  return bytes;
}

async function writeTaken(
  request: SwitchWriteRequest,
  ready: SwitchReady,
  t: TakenPath,
  written: Written,
  tick: () => void,
): Promise<void> {
  if (t.change === 'delete') {
    await dropFile(request.root, t.path);
    written.removed.push(t.path);
  } else {
    const bytes = await readBlob(ready, t.hash as string, t.path);
    const stat = await putFile(request.root, t.path, bytes);
    written.entries.push(entryFor(t.path, t.mode as string, t.hash as string, stat));
  }
  tick();
}

function switchedIndex(ready: SwitchReady, written: Written): GitIndex {
  return setEntries(removeEntries(ready.index, written.removed), written.entries);
}

/** Creates the branch (remote-only) and its `[branch]` section; a refusal ends the write. */
async function writeBranch(
  request: SwitchWriteRequest,
  ready: SwitchReady,
  undo: SwitchUndo,
  after: (step: SwitchWriteStep) => Promise<void>,
): Promise<GitWriteRefusal | null> {
  const { target } = request;
  if (target.remote === null || ready.merge === null) return null;
  const text = decodeConfig(undo.config);
  if (text === null) return { kind: 'unsupported-write', reason: 'non-utf8-config' };
  const created = await createBranch(ready.git, {
    name: target.branch,
    hash: target.commit,
    start: `${target.remote}/${target.branch}`,
    switchFrom: null,
    options: request.options,
  });
  if (!created.ok) return created.refusal;
  undo.state.branchCreated = true;
  await after('branch');
  const next = withBranchSection(text, target.branch, target.remote, ready.merge);
  const config = await writeConfigUnder(
    ready.git,
    undo.config,
    new TextEncoder().encode(next),
  );
  if (!config.ok) return config.refusal;
  undo.state.configWritten = true;
  await after('config');
  return null;
}

async function writeSteps(
  request: SwitchWriteRequest,
  ready: SwitchReady,
  dir: DirectoryHandleLike,
  undo: SwitchUndo,
  after: (step: SwitchWriteStep) => Promise<void>,
): Promise<GitWriteResult<SwitchWritten>> {
  const written = await writeWorktree(request, ready, undo);
  await after('worktree');
  undo.state.indexWritten = true;
  const checksum = await writeIndexUnderLock(
    dir,
    switchedIndex(ready, written),
    request.sha1 ?? nativeSha1,
  );
  await after('index');
  const refusal = await writeBranch(request, ready, undo, after);
  if (refusal) return { ok: false, refusal };
  undo.state.headWritten = true;
  const moved = await switchHead(ready.git, {
    name: request.target.branch,
    hash: request.target.commit,
    from: request.head,
    options: request.options,
  });
  if (!moved.ok) {
    undo.state.headWritten = false;
    return moved;
  }
  await after('head');
  return { ok: true, value: { indexChecksum: checksum, paths: undo.state.touched } };
}

// ---- rollback ----------------------------------------------------------------------------------

/** Puts one working file back: as the person left it, else as `HEAD` has it, else gone. */
async function restoreWorkingFile(
  request: SwitchWriteRequest,
  ready: SwitchReady,
  path: string,
  undo: SwitchUndo,
): Promise<void> {
  const original = undo.originals.has(path)
    ? (undo.originals.get(path) ?? null)
    : await headBytes(ready, request.head.hash as string, path);
  if (original === null) {
    await dropFile(request.root, path);
    return;
  }
  const now = await readOriginal(request.root, path);
  if (now === null || !sameBytes(now, original))
    await putFile(request.root, path, original);
}

async function headBytes(
  ready: SwitchReady,
  commit: string,
  path: string,
): Promise<Uint8Array | null> {
  const entry = asBlobEntry(await entryAt(ready.state.repo, commit, path));
  if (!entry) return null;
  const bytes = await readSmall(ready.state.repo, entry.hash, path);
  return bytes === 'large' ? null : bytes;
}

async function removeAt(
  git: DirectoryHandleLike,
  path: readonly string[],
): Promise<void> {
  let dir = git;
  for (const part of path.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
  await dir.removeEntry(path[path.length - 1] ?? '');
}

async function removeBranch(git: DirectoryHandleLike, name: string): Promise<void> {
  for (const root of [
    ['refs', 'heads'],
    ['logs', 'refs', 'heads'],
  ]) {
    await removeAt(git, [...root, ...name.split('/')]).catch(() => undefined);
  }
}

/**
 * A step threw (an I/O error, not a refusal): `HEAD` and its log, the config, the created branch,
 * the index and the working files go back to what they were. Each step is best effort and the
 * original error is what the caller sees.
 */
async function rollback(
  request: SwitchWriteRequest,
  ready: SwitchReady,
  dir: DirectoryHandleLike,
  undo: SwitchUndo,
): Promise<void> {
  const { git } = ready;
  const { state } = undo;
  const put = (path: string[], bytes: Uint8Array | null) =>
    bytes === null ? removeAt(git, path) : writeGitFileUnder(git, path, bytes);
  await bestEffort([
    async () => {
      if (!state.headWritten) return;
      await put(['HEAD'], undo.head);
      await put(['logs', 'HEAD'], undo.headLog);
    },
    async () => {
      if (state.configWritten) await put(['config'], undo.config);
    },
    async () => {
      if (state.branchCreated) await removeBranch(git, request.target.branch);
    },
    async () => {
      if (state.indexWritten && undo.index) await replaceFile(dir, 'index', undo.index);
    },
    ...state.touched.map((path) => () => restoreWorkingFile(request, ready, path, undo)),
  ]);
}

async function switchUnderLock(
  request: SwitchWriteRequest,
  ready: SwitchReady,
  dir: DirectoryHandleLike,
): Promise<GitWriteResult<SwitchWritten>> {
  const changed = await recheck(request, ready);
  if (changed) return { ok: false, refusal: changed };
  const undo = await backup(request, ready);
  // The test hook `afterStep` stands for a crash (nothing runs after it): its error is not rolled back.
  let crash: unknown;
  const after = async (step: SwitchWriteStep): Promise<void> => {
    await request.injectFailure?.(step);
    try {
      await request.afterStep?.(step);
    } catch (error) {
      crash = error;
      throw error;
    }
  };
  try {
    const result = await writeSteps(request, ready, dir, undo, after);
    if (!result.ok) await rollback(request, ready, dir, undo);
    return result;
  } catch (error) {
    if (error !== crash) await rollback(request, ready, dir, undo);
    throw error;
  }
}

/**
 * Switches the repository to `request.target`, as `git switch` does (see the module comment). Refuses
 * typed, writing nothing, for a `HEAD`, index or working file that is not what the plan read, a lock
 * (`index.lock`, `HEAD.lock`, `config.lock`, the new branch's own), a path the target needs that is
 * in the way, or a remote whose fetch refspec does not map the branch (`tracking-refspec`).
 */
export async function writeSwitch(
  request: SwitchWriteRequest,
): Promise<GitWriteResult<SwitchWritten>> {
  const checked = await checkReady(request);
  if (!checked.ok) return checked;
  const ready = checked.value;
  return withLock<SwitchWritten>(ready.git, ['index'], (dir) =>
    switchUnderLock(request, ready, dir),
  );
}
