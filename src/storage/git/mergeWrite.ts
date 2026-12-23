import { messagePath } from '../../model/quotedName';
import type { DirectoryHandleLike } from '../folder';
import type { GitWriteRefusal, GitWriteResult } from './errors';
import { GitFormatError } from './errors';
import {
  readGitFile,
  readIndexChecksum,
  readIndexModified,
  replaceFile,
  withLock,
  writeGitFileUnder,
} from './gitFiles';
import {
  findEntries,
  makeEntry,
  removeEntries,
  serializeIndex,
  setEntries,
  writeIndex,
  type GitIndex,
  type GitIndexEntry,
} from './gitIndex';
import { sha1 as nativeSha1, type Sha1 } from './hash';
import type { Inflate } from './inflate';
import type { GitTreeEntry } from './objects';
import { bytesToHex } from './objects';
import { readHeadFresh } from './refs';
import { writeObjects } from './writeObjects';
import { dropFile, fileAt, isMissing, putFile } from './worktreeWrite';
import type { GitRepo } from './repo';
import { inspectRepoForWrite, requireBorn, type RepoWriteState } from './repoState';
import type { TakenPath } from './treeMerge';
import {
  checkAttributePaths,
  checkWritePaths,
  compareWorktree,
  loadAttributeSources,
  MAX_FILE_BYTES,
} from './worktree';

/**
 * Prepare merge and Discard merge, the git side (decisions 25, 26, 28 and 31 of stage #4763). The
 * app does what `git merge --no-ff --no-commit` leaves, and what `git merge --abort` undoes, with
 * `.git` writes that follow `gitFiles.ts`'s lock protocol. Every function answers a typed refusal
 * (`GitWriteResult`) and never throws for one; a corrupt or missing object, or an I/O error, still
 * throws, as in the rest of this folder. The project's own `mapping.json` WORKING file is never
 * written here: the session adopts the merged project (decision 27).
 *
 * The order of writes keeps every intermediate state one `git status` reads and `git merge --abort`
 * (or `git reset --merge`) finishes. Git itself refuses `reset --merge` ("Entry ... not uptodate")
 * for an index that holds theirs' content over a working file that still has ours, so Prepare writes
 * the working files BEFORE the index, and the index BEFORE `MERGE_HEAD`:
 *
 * 1. under `index.lock` (compare-and-swap on the index checksum and `HEAD`, recomputed first): the
 *    working-tree files theirs brings are written, those theirs removed are deleted (and the folders
 *    left empty), `ORIG_HEAD`, `MERGE_MSG`, `MERGE_MODE`, then the index, then `MERGE_HEAD` LAST;
 * 2. an interruption before `MERGE_HEAD` leaves no merge in progress: changed files, and an index
 *    that matches them (staged), which `git status` shows and `git reset --hard` undoes; after
 *    `MERGE_HEAD` the state is the merge git itself leaves with a conflict.
 *
 * Discard goes the other way, and `MERGE_HEAD` goes last so the merge stays in progress (and Discard
 * can run again) until everything else is done.
 */

/** The steps a write goes through; the test hook `afterStep` sees each one done. */
export type MergeWriteStep =
  'worktree' | 'orig-head' | 'merge-msg' | 'merge-mode' | 'index' | 'merge-head';

export type MergeStepHook = (step: MergeWriteStep) => void | Promise<void>;

// ---- MERGE_MSG ---------------------------------------------------------------------------------

/** The branch being merged, as `MergeCandidate` names it: `name` short, `remote` null for a local one. */
export interface MergeBranchLabel {
  readonly name: string;
  readonly remote: string | null;
}

const OWN_MARK = '# Mapping merge: app';
const OWN_RE = /^# Mapping merge: app[ \t]*$/m;
const PROPOSAL_MARK = '# Mapping merge proposal: ';
const PROPOSAL_RE = /^# Mapping merge proposal: (\S+)[ \t]*$/m;

/**
 * `MERGE_MSG` (decision 26): git's first line in English, then the comment line `# Mapping merge: app`
 * that tells the app the merge is its own (so Discard may undo it; a merge made in the terminal has
 * no such line), and with a proposal the comment line the app reads back to find it. Git drops
 * comment lines when it commits.
 */
export function mergeMessage(
  branch: MergeBranchLabel,
  currentBranch: string,
  proposalId: string | null,
): string {
  const what =
    branch.remote === null
      ? `branch '${branch.name}'`
      : `remote-tracking branch '${branch.remote}/${branch.name}'`;
  const subject = `Merge ${what} into ${currentBranch}`;
  const proposal = proposalId === null ? '' : `${PROPOSAL_MARK}${proposalId}\n`;
  return `${subject}\n\n${OWN_MARK}\n${proposal}`;
}

export interface ParsedMergeMessage {
  /** The first line that is not blank or a comment. */
  readonly subject: string;
  /** The proposal the `# Mapping merge proposal:` line names; `null` with none. */
  readonly proposalId: string | null;
  /** The merge is the app's own: it has the `# Mapping merge: app` line (or names a proposal). */
  readonly own: boolean;
}

export function parseMergeMessage(text: string): ParsedMergeMessage {
  const subject =
    text.split(/\r?\n/).find((line) => line.trim() !== '' && !line.startsWith('#')) ?? '';
  const proposalId = PROPOSAL_RE.exec(text)?.[1] ?? null;
  return {
    subject: subject.trim(),
    proposalId,
    own: proposalId !== null || OWN_RE.test(text),
  };
}

/** What the merge's decisions came to: `total` conflicts, by who won (`theirs`, `ours`) and `edited` by hand. */
export interface MergeResolved {
  readonly total: number;
  readonly theirs: number;
  readonly ours: number;
  readonly edited: number;
}

const RESOLVED_MARK = '# Mapping merge resolved: ';
const RESOLVED_RE =
  /^# Mapping merge resolved: (\d+) \((\d+) theirs, (\d+) ours, (\d+) edited\)[ \t]*$/m;
const RESOLVED_LINE_RE = /^# Mapping merge resolved: .*(?:\r?\n|$)/gm;

/**
 * `MERGE_MSG`'s `# Mapping merge resolved:` line (stage #5229, D32): written by Conclude merge… once the
 * proposal's decisions are applied and its folder removed, so the commit still counts the conflicts.
 * The words in the file are en-US; git drops comment lines when it commits.
 */
export function withMergeResolved(text: string, resolved: MergeResolved): string {
  const base = text.replace(RESOLVED_LINE_RE, '');
  const sep = base === '' || base.endsWith('\n') ? '' : '\n';
  return `${base}${sep}${RESOLVED_MARK}${resolved.total} (${resolved.theirs} theirs, ${resolved.ours} ours, ${resolved.edited} edited)\n`;
}

/** The counts of the resolved line; `null` without one. */
export function parseMergeResolved(text: string): MergeResolved | null {
  const m = RESOLVED_RE.exec(text);
  if (m === null) return null;
  return {
    total: Number(m[1]),
    theirs: Number(m[2]),
    ours: Number(m[3]),
    edited: Number(m[4]),
  };
}

// ---- the request -------------------------------------------------------------------------------

/** What Prepare needs of `PreparedMerge` (`src/store/gitMerge.ts`, which satisfies it as it is). */
export interface MergeWritePlan {
  readonly headHash: string;
  readonly theirsHash: string;
  readonly baseHash: string;
  /** The project the merge writes to `mapping.json`; `null` when it writes none. */
  readonly project: object | null;
  /** The merge proposal; only its id goes in `MERGE_MSG`. */
  readonly proposal: { readonly id: string } | null;
  /** What theirs changed alone, to write as it is (the project's `mapping.json` included). */
  readonly taken: readonly TakenPath[];
  /** The project's `mapping.json`, from the repository root. */
  readonly mappingPath: string;
}

export interface WriteTools {
  readonly inflate?: Inflate;
  readonly sha1?: Sha1;
  /** Test hook: called after each step; one that throws interrupts the write there. */
  readonly afterStep?: MergeStepHook;
}

export interface PrepareMergeRequest extends WriteTools {
  /** The folder that holds `.git`. */
  readonly root: DirectoryHandleLike;
  readonly plan: MergeWritePlan;
  readonly branch: MergeBranchLabel;
  /** The checksum of the index the plan was made against (`null`: none); another one is `index-changed`. */
  readonly expectedIndexChecksum: string | null;
}

export interface PreparedWrite {
  /** The new index file's checksum. */
  readonly indexChecksum: string;
  /** The working-tree paths written or removed. */
  readonly paths: readonly string[];
}

export interface DiscardMergeRequest extends WriteTools {
  readonly root: DirectoryHandleLike;
  /** What theirs changed alone, recomputed from `HEAD` and `MERGE_HEAD` (decision 31, step 2). */
  readonly taken: readonly TakenPath[];
  /**
   * The project's `mapping.json` when the merge touched it: its index entry and its working file go
   * back to `HEAD`'s blob byte for byte (the caller has suspended the session, decision 18). `null`
   * when theirs left it alone (the merge never wrote it, so uncommitted or staged work on it is the
   * person's and stays).
   */
  readonly mappingPath: string | null;
  /**
   * `false`: stop after the index and the working tree, leaving `MERGE_HEAD`, `MERGE_MSG` and
   * `MERGE_MODE` for `finishMergeDiscard` (the caller removes the merge proposal before, decisions 19 and
   * 31). Default `true`.
   */
  readonly finish?: boolean;
}

// ---- small helpers -----------------------------------------------------------------------------

const encoder = new TextEncoder();

/** Shared with the branch switch (`switchWrite.ts`). */
export const refused = (
  reason: Extract<GitWriteRefusal, { kind: 'unsupported-write' }>['reason'],
  path?: string,
): { ok: false; refusal: GitWriteRefusal } => ({
  ok: false,
  refusal:
    path === undefined
      ? { kind: 'unsupported-write', reason }
      : { kind: 'unsupported-write', reason, path },
});

/** A plain relative path: no empty, `.` or `..` segment and nothing named `.git`. */
function isSafePath(path: string): boolean {
  return path
    .split('/')
    .every(
      (part) =>
        part !== '' && part !== '.' && part !== '..' && part.toLowerCase() !== '.git',
    );
}

export function firstUnsafe(paths: readonly string[]): string | null {
  return paths.find((path) => !isSafePath(path)) ?? null;
}

export const parseMode = (mode: string): number => parseInt(mode, 8);

export async function readSmall(repo: GitRepo, hash: string, path: string) {
  const blob = await repo.readSmallBlob(hash, MAX_FILE_BYTES);
  if (blob === null)
    throw new GitFormatError(`Missing blob ${hash} for ${messagePath(path)}`);
  return blob;
}

/** The tree entry at `path` below the commit's tree, or `null`. */
export async function entryAt(
  repo: GitRepo,
  commitHash: string,
  path: string,
): Promise<GitTreeEntry | null> {
  const commit = await repo.readCommit(commitHash);
  if (commit === null) throw new GitFormatError(`Missing commit ${commitHash}`);
  const parts = path.split('/');
  let tree = commit.tree;
  for (const [i, part] of parts.entries()) {
    const entry = (await repo.readTree(tree))?.find((e) => e.name === part);
    if (!entry) return null;
    if (i === parts.length - 1) return entry;
    if (entry.type !== 'tree') return null;
    tree = entry.hash;
  }
  return null;
}

export async function removeGitFile(
  git: DirectoryHandleLike,
  name: string,
): Promise<void> {
  await git.removeEntry(name).catch((error) => {
    if (!isMissing(error)) throw error;
  });
}

/** The first of these `.git` files whose `.lock` exists: a refusal naming it. */
export async function lockedFile(
  git: DirectoryHandleLike,
  names: readonly string[],
): Promise<GitWriteRefusal | null> {
  for (const name of names) {
    if ((await readGitFile(git, [`${name}.lock`])) !== null) {
      return { kind: 'locked', file: `${name}.lock` };
    }
  }
  return null;
}

export async function inspect(
  request: WriteTools & { readonly root: DirectoryHandleLike },
): Promise<GitWriteResult<RepoWriteState>> {
  const inspected = await inspectRepoForWrite(request.root, {
    ...(request.inflate ? { inflate: request.inflate } : {}),
    ...(request.sha1 ? { sha1: request.sha1 } : {}),
  });
  if (inspected.status === 'none') return refused('no-repository');
  if (inspected.status === 'refused') return { ok: false, refusal: inspected.refusal };
  return { ok: true, value: inspected.state };
}

/** The refusals about the paths a write touches: unsafe names, modes and attributes the writer cannot keep. */
async function checkFiles(
  request: WriteTools & { readonly root: DirectoryHandleLike },
  state: RepoWriteState,
  entries: readonly { readonly path: string; readonly mode: string }[],
): Promise<GitWriteRefusal | null> {
  const unsafe = firstUnsafe(entries.map((e) => e.path));
  if (unsafe !== null) return refused('unsafe-path', unsafe).refusal;
  const byMode = checkWritePaths(entries, state.config.fileMode);
  if (byMode) return byMode;
  const cache = new Map();
  for (const { path } of entries) {
    const sources = await loadAttributeSources(
      request.root,
      state.repo.gitDir,
      path,
      cache,
    );
    const byAttribute = checkAttributePaths([path], sources);
    if (byAttribute) return byAttribute;
  }
  return null;
}

async function step(
  hook: MergeStepHook | undefined,
  name: MergeWriteStep,
): Promise<void> {
  await hook?.(name);
}

/**
 * Writes one top-level `.git` file while Prepare holds `index.lock` (no `<name>.lock` of its own:
 * Chrome refuses it, GWF3); the refusal (a terminal git's lock that appeared) ends the write.
 */
async function gitFile(
  git: DirectoryHandleLike,
  name: string,
  text: string,
  hook: MergeStepHook | undefined,
  after: MergeWriteStep,
): Promise<GitWriteRefusal | null> {
  const written = await writeGitFileUnder(git, [name], encoder.encode(text));
  if (!written.ok) return written.refusal;
  await step(hook, after);
  return null;
}

// ---- Prepare -----------------------------------------------------------------------------------

interface PrepareReady {
  readonly state: RepoWriteState;
  readonly index: GitIndex;
  readonly current: string;
  /** Theirs' files to write (the project's `mapping.json` excluded), and the paths theirs removed. */
  readonly writes: readonly TakenPath[];
  readonly removed: readonly string[];
  /** The project's `mapping.json` at stages 1, 2 and 3 (the sides that have it); empty: left alone. */
  readonly mapping: readonly GitIndexEntry[];
}

/** The state the plan was made against: not a merge already, a branch, `HEAD` and the index unchanged, no conflict. */
function checkState(
  state: RepoWriteState,
  plan: MergeWritePlan,
  expectedIndexChecksum: string | null,
): GitWriteRefusal | null {
  if (state.merge !== null) return refused('merge-in-progress').refusal;
  const unborn = requireBorn(state);
  if (unborn) return unborn;
  if (state.head.ref === null) return refused('detached-head').refusal;
  if (state.head.hash !== plan.headHash) {
    return { kind: 'ref-moved', ref: state.head.ref };
  }
  if (!state.index) return refused('missing-index').refusal;
  if (state.index.checksum !== expectedIndexChecksum) return { kind: 'index-changed' };
  if (state.index.entries.some((entry) => entry.stage !== 0)) {
    return refused('unmerged').refusal;
  }
  return null;
}

async function mappingEntries(
  repo: GitRepo,
  plan: MergeWritePlan,
): Promise<GitIndexEntry[]> {
  const sides: readonly [number, string][] = [
    [1, plan.baseHash],
    [2, plan.headHash],
    [3, plan.theirsHash],
  ];
  const out: GitIndexEntry[] = [];
  for (const [stage, commit] of sides) {
    const entry = await entryAt(repo, commit, plan.mappingPath);
    if (entry && entry.type === 'blob') {
      out.push(
        makeEntry({
          path: plan.mappingPath,
          mode: parseMode(entry.mode),
          hash: entry.hash,
          size: 0,
          lastModified: 0,
          stage,
        }),
      );
    }
  }
  return out;
}

const changesMapping = (plan: MergeWritePlan): boolean =>
  plan.project !== null || plan.taken.some((t) => t.path === plan.mappingPath);

async function checkObjects(
  repo: GitRepo,
  taken: readonly TakenPath[],
): Promise<GitFormatError | null> {
  for (const t of taken) {
    if (t.hash !== null && !(await repo.hasObject(t.hash))) {
      return new GitFormatError(`Missing blob ${t.hash} for ${messagePath(t.path)}`);
    }
  }
  return null;
}

async function checkPrepare(
  request: PrepareMergeRequest,
): Promise<GitWriteResult<PrepareReady>> {
  const { plan } = request;
  const inspected = await inspect(request);
  if (!inspected.ok) return inspected;
  const state = inspected.value;
  const stateRefusal = checkState(state, plan, request.expectedIndexChecksum);
  if (stateRefusal) return { ok: false, refusal: stateRefusal };
  const entries = plan.taken.flatMap((t) =>
    t.mode === null ? [] : [{ path: t.path, mode: t.mode }],
  );
  const fileRefusal = await checkFiles(request, state, entries);
  if (fileRefusal) return { ok: false, refusal: fileRefusal };
  const locked = await lockedFile(state.repo.gitDir, [
    'ORIG_HEAD',
    'MERGE_MSG',
    'MERGE_MODE',
    'MERGE_HEAD',
  ]);
  if (locked) return { ok: false, refusal: locked };
  const missing = await checkObjects(state.repo, plan.taken);
  if (missing) throw missing;
  const own = (t: TakenPath): boolean => t.path !== plan.mappingPath;
  const mapping = changesMapping(plan) ? await mappingEntries(state.repo, plan) : [];
  return {
    ok: true,
    value: {
      state,
      index: state.index as GitIndex,
      current: (state.head.ref ?? '').replace(/^refs\/heads\//, ''),
      writes: plan.taken.filter((t) => own(t) && t.change !== 'delete'),
      removed: plan.taken
        .filter((t) => own(t) && t.change === 'delete')
        .map((t) => t.path),
      mapping,
    },
  };
}

/** What is on the disk now is what the plan read: `HEAD`, the index and the files the merge replaces. */
async function checkUnchanged(
  request: PrepareMergeRequest,
  ready: PrepareReady,
): Promise<GitWriteRefusal | null> {
  const git = ready.state.repo.gitDir;
  if ((await readIndexChecksum(git)) !== request.expectedIndexChecksum) {
    return { kind: 'index-changed' };
  }
  const head = await readHeadFresh(git);
  if (head.ref !== ready.state.head.ref || head.hash !== request.plan.headHash) {
    return { kind: 'ref-moved', ref: ready.state.head.ref ?? 'HEAD' };
  }
  const existing = [
    ...ready.writes.filter((t) => t.change === 'modify').map((t) => t.path),
    ...ready.removed,
  ];
  const compared = await compareWorktree(request.root, ready.index, existing, {
    ...(await indexTime(git)),
    ...(request.sha1 ? { sha1: request.sha1 } : {}),
  });
  if (!compared.ok) return compared.refusal;
  if ([...compared.value.values()].some((status) => status !== 'clean')) {
    return { kind: 'index-changed' };
  }
  for (const t of ready.writes.filter((w) => w.change === 'add')) {
    if ((await fileAt(request.root, t.path)) !== null) return { kind: 'index-changed' };
  }
  return null;
}

export async function indexTime(
  git: DirectoryHandleLike,
): Promise<{ indexLastModified?: number }> {
  const modified = await readIndexModified(git);
  return modified === null ? {} : { indexLastModified: modified };
}

/** Writes and removes theirs' working-tree files; the entries of the written ones, with their stat. */
async function writeWorktree(
  request: PrepareMergeRequest,
  ready: PrepareReady,
): Promise<GitIndexEntry[]> {
  const entries: GitIndexEntry[] = [];
  for (const t of ready.writes) {
    const bytes = await readSmall(ready.state.repo, t.hash as string, t.path);
    if (bytes === 'large')
      throw new GitFormatError(`File too large: ${messagePath(t.path)}`);
    const stat = await putFile(request.root, t.path, bytes);
    entries.push(
      makeEntry({
        path: t.path,
        mode: parseMode(t.mode as string),
        hash: t.hash as string,
        ...stat,
      }),
    );
  }
  for (const path of ready.removed) await dropFile(request.root, path);
  return entries;
}

/** The files theirs brings are not too large: checked before anything is written. */
async function checkSizes(
  repo: GitRepo,
  writes: readonly TakenPath[],
): Promise<GitWriteRefusal | null> {
  for (const t of writes) {
    const blob = await repo.readSmallBlob(t.hash as string, MAX_FILE_BYTES);
    if (blob === 'large') return refused('too-large', t.path).refusal;
  }
  return null;
}

function mergedIndex(
  ready: PrepareReady,
  plan: MergeWritePlan,
  written: readonly GitIndexEntry[],
): GitIndex {
  const gone = [
    ...ready.removed,
    ...(ready.mapping.length > 0 ? [plan.mappingPath] : []),
  ];
  return setEntries(removeEntries(ready.index, gone), [...written, ...ready.mapping]);
}

export async function writeIndexUnderLock(
  dir: DirectoryHandleLike,
  index: GitIndex,
  digest: Sha1,
): Promise<string> {
  const bytes = await serializeIndex(index, digest);
  await replaceFile(dir, 'index', bytes);
  return bytesToHex(bytes.subarray(bytes.length - 20));
}

/** What the `.git` files Prepare writes held before (`null`: absent), to put them back if it fails. */
type MergeFileBackup = readonly [name: string, bytes: Uint8Array | null][];

/** The state to put back when a write step throws: `.git`'s own files and the index as they were. */
interface PrepareUndo {
  readonly files: MergeFileBackup;
  readonly index: Uint8Array | null;
  /** The index file was replaced (the rollback writes the old bytes back). */
  indexWritten: boolean;
}

const PREPARE_FILES = ['ORIG_HEAD', 'MERGE_MSG', 'MERGE_MODE'] as const;

async function backupPrepare(git: DirectoryHandleLike): Promise<PrepareUndo> {
  const files: [string, Uint8Array | null][] = [];
  for (const name of PREPARE_FILES) files.push([name, await readGitFile(git, [name])]);
  return { files, index: await readGitFile(git, ['index']), indexWritten: false };
}

/** Runs each undo step even when an earlier one fails: the original error is what the caller sees. */
export async function bestEffort(
  steps: readonly (() => Promise<unknown>)[],
): Promise<void> {
  for (const run of steps) await run().catch(() => undefined);
}

/**
 * A write step threw (an I/O error such as the browser's `SecurityError` on a handle, not a refusal):
 * the working files go back to `HEAD`'s content (or are removed), the index and `ORIG_HEAD`,
 * `MERGE_MSG` and `MERGE_MODE` to what they held, and `MERGE_HEAD` goes, so a failed Prepare leaves
 * the repository as it found it and the person can try again. Each step is best effort.
 */
async function rollbackPrepare(
  request: PrepareMergeRequest,
  ready: PrepareReady,
  dir: DirectoryHandleLike,
  undo: PrepareUndo,
): Promise<void> {
  const git = ready.state.repo.gitDir;
  const head = request.plan.headHash;
  const paths = [...ready.writes.map((t) => t.path), ...ready.removed];
  await bestEffort([
    ...paths.map((path) => async () => {
      const entry = await entryAt(ready.state.repo, head, path);
      await restoreFile(request, ready.state.repo, { path, entry });
    }),
    async () => {
      if (undo.indexWritten && undo.index) await replaceFile(dir, 'index', undo.index);
    },
    () => removeGitFile(git, 'MERGE_HEAD'),
    ...undo.files.map(
      ([name, bytes]) =>
        () =>
          bytes === null
            ? removeGitFile(git, name)
            : writeGitFileUnder(git, [name], bytes),
    ),
  ]);
}

/** The write steps, in order (see the module comment); `undo.indexWritten` tells the rollback about the index. */
async function writeMerge(
  request: PrepareMergeRequest,
  ready: PrepareReady,
  dir: DirectoryHandleLike,
  undo: PrepareUndo,
  hook: MergeStepHook | undefined,
): Promise<GitWriteResult<PreparedWrite>> {
  const { plan } = request;
  const git = ready.state.repo.gitDir;
  const written = await writeWorktree(request, ready);
  await step(hook, 'worktree');
  const message = mergeMessage(request.branch, ready.current, plan.proposal?.id ?? null);
  const files: readonly [string, string, MergeWriteStep][] = [
    ['ORIG_HEAD', `${plan.headHash}\n`, 'orig-head'],
    ['MERGE_MSG', message, 'merge-msg'],
    ['MERGE_MODE', 'no-ff', 'merge-mode'],
  ];
  for (const [name, text, after] of files) {
    const refusal = await gitFile(git, name, text, hook, after);
    if (refusal) return { ok: false, refusal };
  }
  undo.indexWritten = true;
  const checksum = await writeIndexUnderLock(
    dir,
    mergedIndex(ready, plan, written),
    request.sha1 ?? nativeSha1,
  );
  await step(hook, 'index');
  const head = await gitFile(
    git,
    'MERGE_HEAD',
    `${plan.theirsHash}\n`,
    hook,
    'merge-head',
  );
  if (head) return { ok: false, refusal: head };
  const paths = [...ready.writes.map((t) => t.path), ...ready.removed];
  return { ok: true, value: { indexChecksum: checksum, paths } };
}

async function prepareUnderLock(
  request: PrepareMergeRequest,
  ready: PrepareReady,
  dir: DirectoryHandleLike,
): Promise<GitWriteResult<PreparedWrite>> {
  const git = ready.state.repo.gitDir;
  const changed = await checkUnchanged(request, ready);
  if (changed) return { ok: false, refusal: changed };
  const large = await checkSizes(ready.state.repo, ready.writes);
  if (large) return { ok: false, refusal: large };
  const undo = await backupPrepare(git);
  // The test hook `afterStep` stands for a crash (nothing runs after it): its error is not rolled back.
  let crash: unknown;
  const hook: MergeStepHook | undefined = request.afterStep
    ? async (name) => {
        try {
          await request.afterStep?.(name);
        } catch (error) {
          crash = error;
          throw error;
        }
      }
    : undefined;
  try {
    const result = await writeMerge(request, ready, dir, undo, hook);
    if (!result.ok) await rollbackPrepare(request, ready, dir, undo);
    return result;
  } catch (error) {
    if (error !== crash) await rollbackPrepare(request, ready, dir, undo);
    throw error;
  }
}

/**
 * Prepare merge, steps 1 and 2 of decision 25: `git merge --no-ff --no-commit` for the plan. It
 * rechecks `HEAD`, the index, the paths the merge replaces and the locks first, then writes (under
 * `index.lock`) theirs' working-tree files, `ORIG_HEAD`, `MERGE_MSG`, `MERGE_MODE`, the index (theirs'
 * paths at stage 0; the project's `mapping.json`, when the merge changes it, at stages 1, 2 and 3,
 * as git leaves a conflict, for the session to resolve and stage) and `MERGE_HEAD` last. The merge
 * proposal and the session adopting the project (steps 3 and 4) are the caller's.
 */
export async function prepareMergeWrite(
  request: PrepareMergeRequest,
): Promise<GitWriteResult<PreparedWrite>> {
  const unsafe = firstUnsafe([request.plan.mappingPath]);
  if (unsafe !== null) return refused('unsafe-path', unsafe);
  const checked = await checkPrepare(request);
  if (!checked.ok) return checked;
  const ready = checked.value;
  return withLock<PreparedWrite>(ready.state.repo.gitDir, ['index'], (dir) =>
    prepareUnderLock(request, ready, dir),
  );
}

// ---- Discard -----------------------------------------------------------------------------------

/** A path the merge touched, and what `HEAD` has there (`null`: nothing, so it goes). */
interface Restore {
  readonly path: string;
  readonly entry: GitTreeEntry | null;
}

interface DiscardReady {
  readonly state: RepoWriteState;
  readonly index: GitIndex;
  readonly restores: readonly Restore[];
}

/** Every path the merge touched: what theirs took, the project's `mapping.json` and the conflicted (unmerged) index entries. Other staged or edited work is the person's. */
function touchedPaths(request: DiscardMergeRequest, state: RepoWriteState): string[] {
  const index = state.index as GitIndex;
  const paths = new Set<string>(
    request.mappingPath === null ? [] : [request.mappingPath],
  );
  for (const t of request.taken) paths.add(t.path);
  for (const entry of index.entries) if (entry.stage !== 0) paths.add(entry.path);
  return [...paths].sort();
}

async function checkDiscard(
  request: DiscardMergeRequest,
): Promise<GitWriteResult<DiscardReady>> {
  const inspected = await inspect(request);
  if (!inspected.ok) return inspected;
  const state = inspected.value;
  if (state.merge === null) return refused('no-merge');
  const unborn = requireBorn(state);
  if (unborn) return { ok: false, refusal: unborn };
  if (!state.index) return refused('missing-index');
  const head = state.head.hash as string;
  const paths = touchedPaths(request, state);
  const unsafe = firstUnsafe(paths);
  if (unsafe !== null) return refused('unsafe-path', unsafe);
  const restores: Restore[] = [];
  for (const path of paths)
    restores.push({ path, entry: await entryAt(state.repo, head, path) });
  const heads = restores.flatMap((r) =>
    r.entry ? [{ path: r.path, mode: r.entry.mode }] : [],
  );
  const refusal = await checkFiles(request, state, heads);
  if (refusal) return { ok: false, refusal };
  const locked = await lockedFile(state.repo.gitDir, [
    'MERGE_HEAD',
    'MERGE_MSG',
    'MERGE_MODE',
  ]);
  if (locked) return { ok: false, refusal: locked };
  return { ok: true, value: { state, index: state.index, restores } };
}

/** `HEAD`'s entries for the touched paths (stat zero: git compares the content once); the rest are removed. */
async function restoredIndex(
  ready: DiscardReady,
): Promise<{ index: GitIndex; refusal: GitWriteRefusal | null }> {
  const entries: GitIndexEntry[] = [];
  for (const { path, entry } of ready.restores) {
    if (!entry || entry.type !== 'blob') continue;
    const blob = await readSmall(ready.state.repo, entry.hash, path);
    if (blob === 'large')
      return { index: ready.index, refusal: refused('too-large', path).refusal };
    entries.push(
      makeEntry({
        path,
        mode: parseMode(entry.mode),
        hash: entry.hash,
        size: blob.length,
        lastModified: 0,
      }),
    );
  }
  const gone = ready.restores.map((r) => r.path);
  return { index: setEntries(removeEntries(ready.index, gone), entries), refusal: null };
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/** Puts `HEAD`'s content back in the working file, or removes the file `HEAD` does not have. */
async function restoreFile(
  request: { readonly root: DirectoryHandleLike },
  repo: GitRepo,
  { path, entry }: Restore,
): Promise<void> {
  if (!entry || entry.type !== 'blob') {
    await dropFile(request.root, path);
    return;
  }
  const bytes = await readSmall(repo, entry.hash, path);
  if (bytes === 'large') throw new GitFormatError(`File too large: ${messagePath(path)}`);
  const file = await fileAt(request.root, path);
  if (file && sameBytes(new Uint8Array(await file.arrayBuffer()), bytes)) return;
  await putFile(request.root, path, bytes);
}

async function discardUnderLock(
  request: DiscardMergeRequest,
  ready: DiscardReady,
  dir: DirectoryHandleLike,
): Promise<GitWriteResult<void>> {
  const { afterStep: hook } = request;
  const git = ready.state.repo.gitDir;
  if ((await readIndexChecksum(git)) !== ready.index.checksum) {
    return { ok: false, refusal: { kind: 'index-changed' } };
  }
  const restored = await restoredIndex(ready);
  if (restored.refusal) return { ok: false, refusal: restored.refusal };
  await writeIndexUnderLock(dir, restored.index, request.sha1 ?? nativeSha1);
  await step(hook, 'index');
  // The project's `mapping.json` included, byte for byte (decision 18): the caller has suspended the
  // session, as for the branch switch.
  for (const restore of ready.restores)
    await restoreFile(request, ready.state.repo, restore);
  await step(hook, 'worktree');
  if (request.finish !== false) await removeMergeFiles(git, hook);
  return { ok: true, value: undefined };
}

/** `MERGE_HEAD` goes last: until then the merge is in progress and Discard can run again. */
async function removeMergeFiles(
  git: DirectoryHandleLike,
  hook: MergeStepHook | undefined,
): Promise<void> {
  for (const [name, after] of [
    ['MERGE_MODE', 'merge-mode'],
    ['MERGE_MSG', 'merge-msg'],
    ['MERGE_HEAD', 'merge-head'],
  ] as const) {
    await removeGitFile(git, name);
    await step(hook, after);
  }
}

export interface FinishDiscardRequest extends WriteTools {
  readonly root: DirectoryHandleLike;
}

/**
 * The last step of Discard (decision 31, step 6): removes `MERGE_MODE`, `MERGE_MSG` and `MERGE_HEAD`,
 * `MERGE_HEAD` last. Refuses `no-merge` when none is in progress and `locked` for a `.lock` file.
 */
export async function finishMergeDiscard(
  request: FinishDiscardRequest,
): Promise<GitWriteResult<void>> {
  const inspected = await inspect(request);
  if (!inspected.ok) return inspected;
  const state = inspected.value;
  if (state.merge === null) return refused('no-merge');
  const git = state.repo.gitDir;
  const locked = await lockedFile(git, ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE']);
  if (locked) return { ok: false, refusal: locked };
  await removeMergeFiles(git, request.afterStep);
  return { ok: true, value: undefined };
}

export interface StageMappingRequest extends WriteTools {
  readonly root: DirectoryHandleLike;
  /** The project's `mapping.json`, from the repository root. */
  readonly mappingPath: string;
}

/**
 * Prepare's step 4 with no conflict (decision 25): once the session has written the merged
 * `mapping.json`, the index stages that file at stage 0 in place of the stages 1, 2 and 3 Prepare
 * left. Nothing to do (and `ok`) when the file has no conflict stage. The blob is written first, the
 * index last, under `index.lock` with a compare-and-swap on the index checksum.
 */
export async function stageMergedMapping(
  request: StageMappingRequest,
): Promise<GitWriteResult<void>> {
  const unsafe = firstUnsafe([request.mappingPath]);
  if (unsafe !== null) return refused('unsafe-path', unsafe);
  const inspected = await inspect(request);
  if (!inspected.ok) return inspected;
  const state = inspected.value;
  if (state.merge === null) return refused('no-merge');
  if (!state.index) return refused('missing-index');
  const staged = findEntries(state.index, request.mappingPath);
  if (!staged.some((entry) => entry.stage !== 0)) return { ok: true, value: undefined };
  const made = await workingEntry(request, state, staged);
  if (!made.ok) return made;
  const result = await writeIndex(
    state.repo.gitDir,
    setEntries(state.index, [made.value]),
    request.sha1 ?? nativeSha1,
  );
  return result.ok ? { ok: true, value: undefined } : result;
}

/** The stage 0 entry for the working `mapping.json`: its blob is written now; its mode is ours'. */
async function workingEntry(
  request: StageMappingRequest,
  state: RepoWriteState,
  staged: readonly GitIndexEntry[],
): Promise<GitWriteResult<GitIndexEntry>> {
  const file = await fileAt(request.root, request.mappingPath);
  if (file === null) return { ok: false, refusal: { kind: 'index-changed' } };
  if (file.size > MAX_FILE_BYTES) return refused('too-large', request.mappingPath);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const written = await writeObjects(
    state.repo.gitDir,
    state.repo,
    [{ type: 'blob', content: bytes }],
    request.sha1 ? { sha1: request.sha1 } : {},
  );
  const entry = makeEntry({
    path: request.mappingPath,
    mode: staged.find((e) => e.stage === 2)?.mode ?? 0o100644,
    hash: written.hashes[0] ?? '',
    size: bytes.length,
    lastModified: file.lastModified ?? 0,
  });
  return { ok: true, value: entry };
}

/**
 * Discard merge, the git side of steps 3 and 6 of decision 31 (`git merge --abort`): every path the
 * merge touched goes back to `HEAD`'s content in the index and in the working tree (or is removed,
 * with the folders left empty), then `MERGE_MODE`, `MERGE_MSG` and `MERGE_HEAD` go; `ORIG_HEAD` stays.
 * The project's `mapping.json` goes back like any other path, from `HEAD`'s blob (decision 18).
 * Edits made to the touched files since the merge started are lost (the dialog says so).
 */
export async function discardMergeWrite(
  request: DiscardMergeRequest,
): Promise<GitWriteResult<void>> {
  const checked = await checkDiscard(request);
  if (!checked.ok) return checked;
  const ready = checked.value;
  return withLock<void>(ready.state.repo.gitDir, ['index'], (dir) =>
    discardUnderLock(request, ready, dir),
  );
}

export interface ConcludeMergeRequest extends WriteTools {
  readonly root: DirectoryHandleLike;
  readonly resolved: MergeResolved;
}

/**
 * Conclude merge… (D32): puts the `# Mapping merge resolved:` line in `MERGE_MSG`. Refuses `no-merge`
 * when none is in progress and `locked` for a `.lock` file; replaces an earlier line (a retry).
 */
export async function writeMergeResolved(
  request: ConcludeMergeRequest,
): Promise<GitWriteResult<void>> {
  const inspected = await inspect(request);
  if (!inspected.ok) return inspected;
  const state = inspected.value;
  if (state.merge === null) return refused('no-merge');
  const git = state.repo.gitDir;
  const locked = await lockedFile(git, ['MERGE_MSG']);
  if (locked) return { ok: false, refusal: locked };
  const text = withMergeResolved(state.merge.message ?? '', request.resolved);
  const refusal = await gitFile(git, 'MERGE_MSG', text, request.afterStep, 'merge-msg');
  return refusal ? { ok: false, refusal } : { ok: true, value: undefined };
}
