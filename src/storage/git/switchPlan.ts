import type { DirectoryHandleLike } from '../folder';
import { checkedOutElsewhere } from './branches';
import { diffIndexAgainstTree, type IndexChange } from './commit';
import type { GitWriteReason, GitWriteRefusal } from './errors';
import { readIndexModified } from './gitFiles';
import type { GitIndex, GitIndexEntry } from './gitIndex';
import type { Sha1 } from './hash';
import { resolveProjectTree } from './history';
import type { Inflate } from './inflate';
import { inspectRepoForWrite, type RepoWriteState } from './repoState';
import { mergeTrees, type TakenPath } from './treeMerge';
import {
  checkAttributePaths,
  checkWritePaths,
  compareWorktree,
  loadAttributeSources,
  type PathMode,
  type WorktreeStatus,
} from './worktree';

/**
 * The switch plan (decisions 4 and 10 to 13 of stage #5063): what switching to a branch would do,
 * answered before anything is written. It reads the repository and the working tree and writes
 * nothing, neither in `.git` nor in the folder.
 *
 * - **The paths a switch writes** are `mergeTrees(repo, head, head, target).taken`: with `HEAD`'s
 *   tree as base and ours, everything the target changed. Only the trees that differ are read, and
 *   no blob.
 * - **Uncommitted changes** are the tracked ones of the whole repository: the index against
 *   `HEAD`'s tree and the working tree against the index. Untracked files never count.
 * - **A path is clean** when its index entry equals `HEAD`'s (or both are absent) and its working
 *   file is clean against the index. A path the switch writes that is not clean blocks "Take the
 *   changes along" (git would say "would be overwritten").
 * - **In the way** is a path the target adds where the disk already has a file or a folder and the
 *   index has no entry: it refuses every choice, ignored files included (git overwrites an ignored
 *   file; the app refuses more, never differently).
 * - **Refusals** are typed results: the repository's state, a branch checked out in a linked
 *   worktree, a file/folder swap, and what the browser cannot write (LFS and other filters, a
 *   symbolic link, a submodule, a `100755` file with `core.filemode` true) in a path the switch
 *   writes.
 */

export interface SwitchTarget {
  /** The local branch to move `HEAD` to; `null` for a commit with no branch. */
  readonly branch: string | null;
  /** The commit the target resolves to. */
  readonly commit: string;
}

export interface SwitchPlanRequest {
  /** The repository's working folder (it holds `.git`). */
  readonly root: DirectoryHandleLike;
  readonly target: SwitchTarget;
  /** The project folder inside the repository, as path segments (`[]` for the root). */
  readonly project: readonly string[];
  readonly inflate?: Inflate;
  readonly sha1?: Sha1;
}

/** A tracked path with a change that is not committed. */
export interface UncommittedChange {
  readonly path: string;
  /** The index against `HEAD`; `null` when they agree. */
  readonly staged: IndexChange['change'] | null;
  /** The working file against the index; `null` when they agree. */
  readonly worktree: 'modified' | 'deleted' | null;
}

export interface SwitchPlan {
  /** The paths the switch writes (files only, sorted), with the target's mode and hash. */
  readonly paths: readonly TakenPath[];
  /** Every tracked path with an uncommitted change, sorted by path. */
  readonly uncommitted: readonly UncommittedChange[];
  /** Of those, the ones the switch writes: the reason "Take the changes along" is refused. */
  readonly blocking: readonly UncommittedChange[];
  /** Untracked files and folders where the target writes, sorted: every choice refuses. */
  readonly inTheWay: readonly string[];
  /** The target has the project's `mapping.json`. */
  readonly projectInTarget: boolean;
  readonly choices: {
    readonly takeAlong: boolean;
    readonly discard: boolean;
  };
  /** Objects read from the storage by the plan (a cache hit does not count). */
  readonly objectReads: number;
}

export type SwitchPlanResult =
  | { readonly ok: true; readonly plan: SwitchPlan }
  | { readonly ok: false; readonly refusal: GitWriteRefusal };

const HEADS = 'refs/heads/';

const refuse = (reason: GitWriteReason, path?: string): SwitchPlanResult => ({
  ok: false,
  refusal: {
    kind: 'unsupported-write',
    reason,
    ...(path === undefined ? {} : { path }),
  },
});

function isMissing(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotFoundError' || name === 'TypeMismatchError';
}

// ------------------------------------------------------------------------------- the disk

type DiskEntry = 'file' | 'folder' | 'empty-folder' | null;

/** What the working folder holds at `path` (relative, `/`-separated). */
async function diskAt(root: DirectoryHandleLike, path: string): Promise<DiskEntry> {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  let dir = root;
  try {
    for (const part of parts) dir = await dir.getDirectoryHandle(part);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  try {
    await dir.getFileHandle(name);
    return 'file';
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  try {
    const folder = await dir.getDirectoryHandle(name);
    for await (const unused of folder.values()) {
      void unused;
      return 'folder';
    }
    return 'empty-folder';
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

const hasStageZero = (index: GitIndex, path: string): boolean =>
  index.entries.some((entry) => entry.path === path && entry.stage === 0);

/** The path itself, or the first of its parents, that the disk holds and the index does not. */
async function inTheWayAt(
  root: DirectoryHandleLike,
  index: GitIndex,
  tracked: ReadonlySet<string>,
  path: string,
): Promise<string | null> {
  if (tracked.has(path)) return null;
  const parts = path.split('/');
  for (let depth = 1; depth < parts.length; depth++) {
    const parent = parts.slice(0, depth).join('/');
    if ((await diskAt(root, parent)) === 'file' && !hasStageZero(index, parent))
      return parent;
  }
  const here = await diskAt(root, path);
  return here === 'file' || here === 'folder' ? path : null;
}

async function findInTheWay(
  root: DirectoryHandleLike,
  index: GitIndex,
  added: readonly TakenPath[],
): Promise<string[]> {
  const tracked = new Set(
    index.entries.filter((entry) => entry.stage === 0).map((entry) => entry.path),
  );
  const found = new Set<string>();
  for (const taken of added) {
    const blocker = await inTheWayAt(root, index, tracked, taken.path);
    if (blocker !== null) found.add(blocker);
  }
  return [...found].sort();
}

// ------------------------------------------------------------ uncommitted changes

function mergeChanges(
  staged: readonly IndexChange[],
  worktree: ReadonlyMap<string, WorktreeStatus>,
): UncommittedChange[] {
  const byPath = new Map<string, UncommittedChange>();
  for (const { path, change } of staged) {
    byPath.set(path, { path, staged: change, worktree: null });
  }
  for (const [path, status] of worktree) {
    if (status !== 'modified' && status !== 'deleted') continue;
    const known = byPath.get(path);
    byPath.set(path, { path, staged: known?.staged ?? null, worktree: status });
  }
  return [...byPath.values()].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
}

async function findUncommitted(
  state: RepoWriteState,
  index: GitIndex,
  headTree: string,
  root: DirectoryHandleLike,
  sha1: Sha1 | undefined,
): Promise<
  { ok: true; value: UncommittedChange[] } | { ok: false; refusal: GitWriteRefusal }
> {
  const staged = await diffIndexAgainstTree(state.repo, index, headTree);
  const modified = await readIndexModified(state.repo.gitDir);
  const paths = index.entries.filter((entry) => entry.stage === 0).map((e) => e.path);
  const result = await compareWorktree(root, index, paths, {
    ...(sha1 ? { sha1 } : {}),
    ...(modified === null ? {} : { indexLastModified: modified }),
  });
  if (!result.ok) return result;
  return { ok: true, value: mergeChanges(staged, result.value) };
}

// -------------------------------------------------------------------- what cannot be written

function stageZeroEntry(index: GitIndex, path: string): GitIndexEntry | undefined {
  return index.entries.find((entry) => entry.path === path && entry.stage === 0);
}

/** The mode of what the switch writes or removes at each path. */
function modesOf(
  taken: readonly TakenPath[],
  index: GitIndex,
): { path: string; mode: PathMode }[] {
  const out: { path: string; mode: PathMode }[] = [];
  for (const entry of taken) {
    const mode = entry.mode ?? stageZeroEntry(index, entry.path)?.mode;
    if (mode !== undefined) out.push({ path: entry.path, mode });
  }
  return out;
}

async function unwritable(
  state: RepoWriteState,
  root: DirectoryHandleLike,
  taken: readonly TakenPath[],
  index: GitIndex,
): Promise<GitWriteRefusal | null> {
  const mode = checkWritePaths(modesOf(taken, index), state.config.fileMode);
  if (mode) return mode;
  const cache = new Map();
  for (const { path } of taken) {
    const sources = await loadAttributeSources(root, state.repo.gitDir, path, cache);
    const found = checkAttributePaths([path], sources);
    if (found) return found;
  }
  return null;
}

// ------------------------------------------------------------------ the project in the target

async function projectIn(
  state: RepoWriteState,
  targetTree: string,
  project: readonly string[],
): Promise<boolean> {
  const folder = await resolveProjectTree(state.repo, targetTree, project);
  if (folder === null) return false;
  const entries = await state.repo.readTree(folder);
  return entries?.some((e) => e.name === 'mapping.json' && e.type === 'blob') ?? false;
}

// ----------------------------------------------------------------------- the checks first

/** The refusals that need no tree: the state of the repository and of the branch. */
async function refusedFirst(
  state: RepoWriteState,
  target: SwitchTarget,
): Promise<SwitchPlanResult | null> {
  if (state.unborn) return refuse('unborn-branch');
  if (state.merge) return refuse('merge-in-progress');
  if (!state.index) return refuse('missing-index');
  const unmerged = state.index.entries.find((entry) => entry.stage !== 0);
  if (unmerged) return refuse('unmerged', unmerged.path);
  if (target.branch === null) return null;
  if (state.head.ref === `${HEADS}${target.branch}`)
    return refuse('current-branch', target.branch);
  const elsewhere = await checkedOutElsewhere(state.repo.gitDir);
  if (elsewhere.has(`${HEADS}${target.branch}`))
    return refuse('checked-out-elsewhere', target.branch);
  return null;
}

async function treesOf(
  state: RepoWriteState,
  target: SwitchTarget,
): Promise<{ head: string; target: string } | null> {
  const [head, tip] = await Promise.all([
    state.head.hash === null ? null : state.repo.readCommit(state.head.hash),
    state.repo.readCommit(target.commit),
  ]);
  return head && tip ? { head: head.tree, target: tip.tree } : null;
}

/**
 * What switching to `target` would do. Refusals are typed results; a corrupt repository is still a
 * `GitFormatError` throw, as in the rest of the reader.
 */
export async function planSwitch(request: SwitchPlanRequest): Promise<SwitchPlanResult> {
  const { root, target, project } = request;
  const inspected = await inspectRepoForWrite(root, {
    ...(request.inflate ? { inflate: request.inflate } : {}),
    ...(request.sha1 ? { sha1: request.sha1 } : {}),
  });
  if (inspected.status === 'none') return refuse('no-repository');
  if (inspected.status === 'refused') return { ok: false, refusal: inspected.refusal };
  const { state } = inspected;
  const first = await refusedFirst(state, target);
  if (first) return first;
  const trees = await treesOf(state, target);
  if (!trees) return refuse('no-repository');
  return planFrom(request, state, state.index as GitIndex, trees, project);
}

async function planFrom(
  request: SwitchPlanRequest,
  state: RepoWriteState,
  index: GitIndex,
  trees: { head: string; target: string },
  project: readonly string[],
): Promise<SwitchPlanResult> {
  const reads = state.repo.stats.objectReads;
  const merged = await mergeTrees(state.repo, trees.head, trees.head, trees.target);
  const swap = merged.conflicts[0];
  if (swap) return refuse('file-folder', swap.path);
  const bad = await unwritable(state, request.root, merged.taken, index);
  if (bad) return { ok: false, refusal: bad };
  const uncommitted = await findUncommitted(
    state,
    index,
    trees.head,
    request.root,
    request.sha1,
  );
  if (!uncommitted.ok) return { ok: false, refusal: uncommitted.refusal };
  const written = new Set(merged.taken.map((entry) => entry.path));
  const blocking = uncommitted.value.filter((change) => written.has(change.path));
  const added = merged.taken.filter((entry) => entry.change === 'add');
  const inTheWay = await findInTheWay(request.root, index, added);
  const projectInTarget = await projectIn(state, trees.target, project);
  const discard = inTheWay.length === 0;
  return {
    ok: true,
    plan: {
      paths: merged.taken,
      uncommitted: uncommitted.value,
      blocking,
      inTheWay,
      projectInTarget,
      choices: { takeAlong: discard && blocking.length === 0, discard },
      objectReads: state.repo.stats.objectReads - reads,
    },
  };
}
