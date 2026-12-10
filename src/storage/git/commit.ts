import type { GitWriteResult } from './errors';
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

/** Writes the tree objects of `index` (stage 0 entries only) and gives the root's id. */
export async function writeIndexTrees(
  git: GitRepo['gitDir'],
  repo: Pick<GitRepo, 'hasObject'>,
  index: GitIndex,
  options: WriteObjectsOptions = {},
): Promise<TreesResult> {
  const pending: NewGitObject[] = [];
  const entries = index.entries.filter((entry) => entry.stage === 0);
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

async function treeFilesBelow(
  repo: Pick<GitRepo, 'readTree'>,
  hash: string,
  prefix: string,
  out: IndexChange[],
): Promise<void> {
  for (const entry of (await repo.readTree(hash)) ?? []) {
    if (entry.type === 'tree') {
      await treeFilesBelow(repo, entry.hash, `${prefix}${entry.name}/`, out);
    } else out.push({ path: `${prefix}${entry.name}`, change: 'deleted' });
  }
}

async function diffFolder(
  repo: Pick<GitRepo, 'readTree'>,
  treeHash: string | null,
  entries: readonly GitIndexEntry[],
  depth: number,
  prefix: string,
  cache: GitCacheTree | null,
  out: IndexChange[],
): Promise<void> {
  if (treeHash !== null && reusable(cache) && cache.hash === treeHash) return;
  const treeEntries = treeHash === null ? [] : ((await repo.readTree(treeHash)) ?? []);
  const { files, folders } = groupAt(entries, depth);
  const indexFiles = new Map(files.map((f) => [f.path.slice(prefix.length), f]));
  const treeByName = new Map(treeEntries.map((e) => [e.name, e]));
  for (const entry of treeEntries) {
    const inIndexFile = indexFiles.get(entry.name);
    const inIndexFolder = folders.get(entry.name);
    if (entry.type === 'tree') {
      const child = cache?.children.find((c) => c.name === entry.name) ?? null;
      await diffFolder(
        repo,
        entry.hash,
        inIndexFolder ?? [],
        depth + 1,
        `${prefix}${entry.name}/`,
        child,
        out,
      );
      if (inIndexFile) out.push({ path: inIndexFile.path, change: 'added' });
    } else if (inIndexFile) {
      if (
        inIndexFile.hash !== entry.hash ||
        inIndexFile.mode.toString(8) !== entry.mode
      ) {
        out.push({ path: inIndexFile.path, change: 'modified' });
      }
      if (inIndexFolder) {
        await diffFolder(
          repo,
          null,
          inIndexFolder,
          depth + 1,
          `${prefix}${entry.name}/`,
          null,
          out,
        );
      }
    } else {
      out.push({ path: `${prefix}${entry.name}`, change: 'deleted' });
      if (inIndexFolder) {
        await diffFolder(
          repo,
          null,
          inIndexFolder,
          depth + 1,
          `${prefix}${entry.name}/`,
          null,
          out,
        );
      }
    }
  }
  for (const [name, file] of indexFiles) {
    if (!treeByName.has(name)) out.push({ path: file.path, change: 'added' });
  }
  for (const [name, list] of folders) {
    if (treeByName.has(name)) continue;
    await diffFolder(repo, null, list, depth + 1, `${prefix}${name}/`, null, out);
  }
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
  const entries = index.entries.filter((entry) => entry.stage === 0);
  await diffFolder(repo, treeHash, entries, 0, '', index.cacheTree, out);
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
}

export interface CommitOutcome {
  readonly hash: string;
  readonly treesWritten: number;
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
  if (parent?.tree === trees.rootHash) {
    return {
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'nothing-to-commit' },
    };
  }
  const clock = (request.options?.now ?? systemClock)();
  const who = {
    name: clean(request.author.name),
    email: clean(request.author.email),
    timestamp: clock.seconds,
    timezone: offsetText(clock.offsetMinutes),
  };
  const commit: GitCommit = {
    tree: trees.rootHash,
    parents: [head.hash],
    author: who,
    committer: who,
    message: request.message,
  };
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
    `commit: ${commitSubject(request.message)}`,
    request.refOptions,
  );
  if (!moved.ok) return moved;
  return { ok: true, value: { hash, treesWritten: trees.treesWritten } };
}
