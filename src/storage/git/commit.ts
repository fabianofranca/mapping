import type { DirectoryHandleLike } from '../folder';
import { GitFormatError, type GitWriteResult } from './errors';
import type { GitCacheTree, GitIndex, GitIndexEntry } from './gitIndex';
import { writeIndex } from './gitIndex';
import { hashObject, sha1 as nativeSha1 } from './hash';
import {
  serializeCommit,
  serializeTree,
  type GitCommit,
  type GitTreeEntry,
} from './objects';
import { moveBranch, offsetText, type RefClock, type RefWriteOptions } from './refs';
import type { GitRepo } from './repo';
import type { RepoWriteState } from './repoState';
import {
  writeObjects,
  type NewGitObject,
  type WriteObjectsOptions,
} from './writeObjects';

/**
 * The trees and the commit object (decision 15 and 16 of stage #4763). The trees are built from the
 * index, as `git write-tree` does: a folder whose `TREE` cache entry is valid is reused as it is,
 * and only the tree objects the repository does not have are written (counted). The commit's order
 * of writes is objects, then the index, then the branch ref with a compare-and-swap on the hash
 * `HEAD` had when the commit was read.
 */

export interface TreesResult {
  readonly rootHash: string;
  /** The cache tree of the whole index, every folder valid: what git writes after a commit. */
  readonly cacheTree: GitCacheTree;
  /** Tree objects written now (the ones the repository did not have). */
  readonly treesWritten: number;
}

interface Built {
  readonly hash: string;
  readonly node: GitCacheTree;
}

interface Group {
  readonly files: GitIndexEntry[];
  readonly folders: Map<string, GitIndexEntry[]>;
}

/** The merged entries of `entries` split into the files of this folder and the entries of each subfolder. */
function groupAt(entries: readonly GitIndexEntry[], depth: number): Group {
  const files: GitIndexEntry[] = [];
  const folders = new Map<string, GitIndexEntry[]>();
  for (const entry of entries) {
    const parts = entry.path.split('/');
    if (parts.length - 1 === depth) {
      files.push(entry);
      continue;
    }
    const name = parts[depth] ?? '';
    const list = folders.get(name);
    if (list) list.push(entry);
    else folders.set(name, [entry]);
  }
  return { files, folders };
}

const reusable = (node: GitCacheTree | null): node is GitCacheTree =>
  node !== null && node.entryCount >= 0 && node.hash !== null;

async function buildFolder(
  entries: readonly GitIndexEntry[],
  depth: number,
  name: string,
  cache: GitCacheTree | null,
  pending: NewGitObject[],
  digest: NonNullable<WriteObjectsOptions['sha1']>,
): Promise<Built> {
  if (reusable(cache) && cache.hash !== null) return { hash: cache.hash, node: cache };
  const { files, folders } = groupAt(entries, depth);
  const tree: Pick<GitTreeEntry, 'mode' | 'name' | 'hash'>[] = [];
  const children: GitCacheTree[] = [];
  for (const [folder, list] of folders) {
    const child = cache?.children.find((c) => c.name === folder) ?? null;
    const built = await buildFolder(list, depth + 1, folder, child, pending, digest);
    tree.push({ mode: '40000', name: folder, hash: built.hash });
    children.push(built.node);
  }
  for (const file of files) {
    const base = file.path.slice(file.path.lastIndexOf('/') + 1);
    tree.push({ mode: file.mode.toString(8), name: base, hash: file.hash });
  }
  const content = serializeTree(tree);
  pending.push({ type: 'tree', content });
  const hash = await hashObject('tree', content, digest);
  children.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { hash, node: { name, entryCount: entries.length, hash, children } };
}

/**
 * The entries a commit's tree holds: stage 0, without the intent-to-add ones (`git add -N`). git's
 * own `write-tree` leaves them out (the file is "not yet added"), so the commit does not carry an
 * empty blob for them, and the index keeps them as intent-to-add.
 */
const committed = (index: GitIndex): GitIndexEntry[] =>
  index.entries.filter((entry) => entry.stage === 0 && !entry.intentToAdd);

/** Writes the tree objects of `index` (stage 0 entries only) and gives the root's id. */
export async function writeIndexTrees(
  git: GitRepo['gitDir'],
  repo: Pick<GitRepo, 'hasObject'>,
  index: GitIndex,
  options: WriteObjectsOptions = {},
): Promise<TreesResult> {
  const pending: NewGitObject[] = [];
  const entries = committed(index);
  const built = await buildFolder(
    entries,
    0,
    '',
    index.cacheTree,
    pending,
    options.sha1 ?? nativeSha1,
  );
  const written = await writeObjects(git, repo, pending, options);
  return {
    rootHash: built.hash,
    cacheTree: built.node,
    treesWritten: written.written.length,
  };
}

// ---- what differs from HEAD --------------------------------------------------------------------

export interface IndexChange {
  readonly path: string;
  readonly change: 'added' | 'modified' | 'deleted';
}

interface DiffContext {
  readonly repo: Pick<GitRepo, 'readTree'>;
  readonly out: IndexChange[];
}

/** What the index holds at one folder, by name: its files and the entries below its subfolders. */
interface DiffLevel {
  readonly depth: number;
  readonly prefix: string;
  readonly cache: GitCacheTree | null;
  readonly files: ReadonlyMap<string, GitIndexEntry>;
  readonly folders: ReadonlyMap<string, readonly GitIndexEntry[]>;
}

const sameFile = (file: GitIndexEntry, entry: { hash: string; mode: string }): boolean =>
  file.hash === entry.hash && file.mode.toString(8) === entry.mode;

/** One entry of the tree against what the index has under its name (a file, a folder, or both). */
async function diffTreeEntry(
  ctx: DiffContext,
  level: DiffLevel,
  entry: { name: string; type: string; hash: string; mode: string },
): Promise<void> {
  const file = level.files.get(entry.name);
  const folder = level.folders.get(entry.name);
  const below = `${level.prefix}${entry.name}/`;
  if (entry.type === 'tree') {
    const child = level.cache?.children.find((c) => c.name === entry.name) ?? null;
    await diffFolder(ctx, entry.hash, folder ?? [], level.depth + 1, below, child);
    if (file) ctx.out.push({ path: file.path, change: 'added' });
    return;
  }
  if (!file) ctx.out.push({ path: `${level.prefix}${entry.name}`, change: 'deleted' });
  else if (!sameFile(file, entry)) ctx.out.push({ path: file.path, change: 'modified' });
  if (folder) await diffFolder(ctx, null, folder, level.depth + 1, below, null);
}

/** What the index has under names the tree lacks: new files, and folders of new files. */
async function diffNewEntries(
  ctx: DiffContext,
  level: DiffLevel,
  known: ReadonlySet<string>,
): Promise<void> {
  for (const [name, file] of level.files) {
    if (!known.has(name)) ctx.out.push({ path: file.path, change: 'added' });
  }
  for (const [name, below] of level.folders) {
    if (known.has(name)) continue;
    await diffFolder(ctx, null, below, level.depth + 1, `${level.prefix}${name}/`, null);
  }
}

/** A tree HEAD points to that cannot be read (a partial clone) is an error, not an empty folder. */
async function readTreeOrThrow(
  repo: Pick<GitRepo, 'readTree'>,
  hash: string,
): Promise<GitTreeEntry[]> {
  const entries = await repo.readTree(hash);
  if (entries === null) throw new GitFormatError(`Missing tree ${hash}`);
  return entries;
}

async function diffFolder(
  ctx: DiffContext,
  treeHash: string | null,
  entries: readonly GitIndexEntry[],
  depth: number,
  prefix: string,
  cache: GitCacheTree | null,
): Promise<void> {
  if (treeHash !== null && reusable(cache) && cache.hash === treeHash) return;
  const treeEntries = treeHash === null ? [] : await readTreeOrThrow(ctx.repo, treeHash);
  const { files: list, folders } = groupAt(entries, depth);
  const files = new Map(list.map((f) => [f.path.slice(prefix.length), f]));
  const level: DiffLevel = { depth, prefix, cache, files, folders };
  for (const entry of treeEntries) await diffTreeEntry(ctx, level, entry);
  await diffNewEntries(ctx, level, new Set(treeEntries.map((e) => e.name)));
}

/**
 * The files whose index entry differs from the tree `treeHash` (`null`: no commit, everything is
 * added), sorted by path. A folder whose valid cache entry equals the tree's hash is not opened.
 */
export async function diffIndexAgainstTree(
  repo: Pick<GitRepo, 'readTree'>,
  index: GitIndex,
  treeHash: string | null,
): Promise<IndexChange[]> {
  const out: IndexChange[] = [];
  const entries = committed(index);
  await diffFolder({ repo, out }, treeHash, entries, 0, '', index.cacheTree);
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

// ---- the commit --------------------------------------------------------------------------------

export interface CommitIdentity {
  readonly name: string;
  readonly email: string;
}

export interface CommitRequest {
  readonly state: RepoWriteState;
  /** The staged index (in memory); its `checksum` is the compare-and-swap value for the file. */
  readonly index: GitIndex;
  readonly message: string;
  readonly author: CommitIdentity;
  readonly refOptions: RefWriteOptions;
  readonly options?: WriteObjectsOptions & { readonly now?: () => RefClock };
  /**
   * The merge commit (decision 29): `MERGE_HEAD`'s commit becomes the second parent, the reflog says
   * `commit (merge): <subject>`, a tree equal to `HEAD`'s is allowed, and `MERGE_HEAD`, `MERGE_MODE`
   * and `MERGE_MSG` go once the branch moved (`ORIG_HEAD` stays).
   */
  readonly mergeHead?: string;
}

export interface CommitOutcome {
  readonly hash: string;
  readonly treesWritten: number;
  /** The commit exists, but `MERGE_HEAD`, `MERGE_MODE` or `MERGE_MSG` could not be removed. */
  readonly mergeCleanup?: 'failed';
}

/** git's default cleanup: no leading or trailing blank lines, no trailing spaces, `\n` line ends. */
export function cleanMessage(message: string): string {
  const lines = message
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''));
  while (lines[0] === '') lines.shift();
  while (lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}

const clean = (text: string): string => text.replace(/[<>\n\r]/g, '').trim();

/** The first line of the message: the reflog's `commit: <subject>`. */
export function commitSubject(message: string): string {
  const line = message.split('\n').find((l) => l.trim() !== '');
  return (line ?? '').trim();
}

function systemClock(): RefClock {
  const now = new Date();
  return {
    seconds: Math.floor(now.getTime() / 1000),
    offsetMinutes: -now.getTimezoneOffset(),
  };
}

function commitObject(request: CommitRequest, tree: string, parent: string): GitCommit {
  const parents =
    request.mergeHead === undefined ? [parent] : [parent, request.mergeHead];
  const clock = (request.options?.now ?? systemClock)();
  const who = {
    name: clean(request.author.name),
    email: clean(request.author.email),
    timestamp: clock.seconds,
    timezone: offsetText(clock.offsetMinutes),
  };
  return {
    tree,
    parents,
    author: who,
    committer: who,
    message: cleanMessage(request.message),
  };
}

/** A merge commit is made even when its tree equals `HEAD`'s; a plain one is not. */
const isNothing = (
  request: CommitRequest,
  parentTree: string | undefined,
  tree: string,
) => request.mergeHead === undefined && parentTree === tree;

const reflogMessage = (request: CommitRequest): string =>
  `${request.mergeHead === undefined ? 'commit' : 'commit (merge)'}: ${commitSubject(request.message)}`;

/** `MERGE_HEAD` first, so an interruption never leaves a merge that points at a commit already merged. */
export async function endMerge(
  git: DirectoryHandleLike,
  mergeHead: string | undefined,
): Promise<void> {
  if (mergeHead === undefined) return;
  for (const name of ['MERGE_HEAD', 'MERGE_MODE', 'MERGE_MSG']) {
    await git.removeEntry(name).catch((error: unknown) => {
      const kind = (error as { name?: string } | null)?.name;
      if (kind !== 'NotFoundError' && kind !== 'TypeMismatchError') throw error;
    });
  }
}

/**
 * Builds the trees, writes the commit, then the index, then moves the branch `HEAD` is on. Refuses
 * with `nothing-to-commit` when the new tree equals `HEAD`'s, `ref-moved` when the branch is not
 * where the state read it (nothing is committed; the objects written stay unreferenced) and
 * `index-changed` when `.git/index` changed since it was read.
 */
export async function commitIndex(
  request: CommitRequest,
): Promise<GitWriteResult<CommitOutcome>> {
  const { state, index } = request;
  const { repo, head } = state;
  if (head.ref === null || head.hash === null) {
    return { ok: false, refusal: { kind: 'unsupported-write', reason: 'detached-head' } };
  }
  const writeOptions: WriteObjectsOptions = request.options ?? {};
  const trees = await writeIndexTrees(repo.gitDir, repo, index, writeOptions);
  const parent = await repo.readCommit(head.hash);
  if (isNothing(request, parent?.tree, trees.rootHash)) {
    return {
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'nothing-to-commit' },
    };
  }
  const commit = commitObject(request, trees.rootHash, head.hash);
  const written = await writeObjects(
    repo.gitDir,
    repo,
    [{ type: 'commit', content: serializeCommit(commit) }],
    writeOptions,
  );
  const hash = written.hashes[0] ?? '';
  const indexWritten = await writeIndex(
    repo.gitDir,
    { ...index, cacheTree: trees.cacheTree },
    writeOptions.sha1 ?? nativeSha1,
  );
  if (!indexWritten.ok) return indexWritten;
  const moved = await moveBranch(
    repo.gitDir,
    head.ref,
    head.hash,
    hash,
    reflogMessage(request),
    request.refOptions,
  );
  if (!moved.ok) return moved;
  // The branch moved: the commit exists, so a cleanup failure is reported, never a failed commit.
  const cleanup = await endMerge(repo.gitDir, request.mergeHead).then(
    () => ({}),
    () => ({ mergeCleanup: 'failed' as const }),
  );
  return { ok: true, value: { hash, treesWritten: trees.treesWritten, ...cleanup } };
}
