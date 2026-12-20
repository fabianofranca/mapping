import type { Proposal } from '../model';
import type { DirectoryHandleLike } from '../storage/folder';
import {
  diffIndexAgainstTree,
  commitIndex,
  commitSubject,
  endMerge,
} from '../storage/git/commit';
import { GitIndexPathError, type GitWriteRefusal } from '../storage/git/errors';
import { readGitFile, readIndexModified } from '../storage/git/gitFiles';
import { openGitRepo, type GitRepo } from '../storage/git/repo';
import { findEntries, setEntries, type GitIndex } from '../storage/git/gitIndex';
import type { Inflate } from '../storage/git/inflate';
import { findMergeBase, isAncestor } from '../storage/git/mergeBase';
import {
  parseMergeMessage,
  parseMergeResolved,
  writeMergeResolved,
} from '../storage/git/mergeWrite';
import {
  inspectRepoForWrite,
  requireBorn,
  type MergeInProgress,
  type RepoWriteState,
} from '../storage/git/repoState';
import { stageProject } from '../storage/git/stage';
import { MAPPING_FILE } from '../storage/types';
import { reportError } from '../utils/report';
import {
  authorError,
  authorPrefill,
  rememberAuthor,
  reflogIdentity,
  type AuthorPrefill,
} from './gitIdentity';

// The commit flow (stage #4763, GW3, decisions 15 to 17): the plan the dialog shows, and the commit
// itself (flush, stage, trees, commit object, index, branch). The caller has already asked for the
// write permission (it needs the click's user activation).

export interface CommitEnv {
  /** The folder that holds `.git`. */
  readonly root: DirectoryHandleLike;
  /** The project folder under `root`. */
  readonly projectPath: readonly string[];
  readonly inflate: Inflate | undefined;
  /** Saves the open project to its folder (the session's `flush`) before anything is staged. */
  readonly flush: () => Promise<unknown>;
  /**
   * The open project's proposal with that id, or `null`: a merge commit refuses while `MERGE_MSG`'s
   * merge proposal is open (decision 29) and counts its decisions for the message. Without it every
   * proposal reads as missing.
   */
  readonly proposal?: (id: string) => Proposal | null;
}

/** The merge commit the dialog shows (decision 29); `null` for a plain commit. */
export interface CommitMergePlan {
  /** `HEAD` and `MERGE_HEAD`. */
  readonly parents: readonly [string, string];
  /** `MERGE_MSG` without its comment lines: the message's prefill. */
  readonly message: string;
  /** The merge is the app's own (Discard exists). */
  readonly own: boolean;
  readonly proposalId: string | null;
  /** "N conflicts resolved in Mapping (a theirs, b ours)": the proposal's decisions; `null` with none. */
  readonly resolved: {
    readonly total: number;
    readonly theirs: number;
    readonly ours: number;
    /** Conflicts the person edited (stage #5229): accepted with their own `value`, not counted in `theirs`. */
    readonly edited: number;
  } | null;
  /** `HEAD` is an ancestor of `MERGE_HEAD`: git would fast-forward, the app makes the merge commit. */
  readonly fastForward: boolean;
}

export interface CommitFile {
  /** Relative to the repository root, `/`-separated. */
  readonly path: string;
  readonly change: 'added' | 'modified' | 'deleted';
  /** Not under the project folder: it was staged elsewhere and the commit takes it too. */
  readonly outside: boolean;
}

export interface CommitPlan {
  readonly branch: string | null;
  readonly files: readonly CommitFile[];
  readonly author: AuthorPrefill;
  /** `commit.gpgsign` is on: the dialog warns that the app does not sign. */
  readonly gpgSign: boolean;
  /** Why a commit cannot be made now; `null` when it can. */
  readonly refusal: GitWriteRefusal | null;
  /** The commit `HEAD` was at when the plan was read; the dialog hands it back as `expectedHead`. */
  readonly head: string | null;
  /** Set while a merge is in progress: the commit is the merge commit. */
  readonly merge?: CommitMergePlan | null;
}

export type CommitPlanResult =
  { readonly status: 'plan'; readonly plan: CommitPlan } | { readonly status: 'error' };

export interface CommitRequest {
  readonly message: string;
  readonly author: { readonly name: string; readonly email: string };
  /** The `CommitPlan.head` the dialog was opened at: a `HEAD` elsewhere refuses `ref-moved`. */
  readonly expectedHead?: string | null;
}

export type CommitOutcome =
  | {
      readonly status: 'committed';
      readonly hash: string;
      readonly branch: string;
      /** The commit is a merge commit (two parents). */
      readonly merge?: boolean;
      /** The merge commit exists, but git's merge files could not be removed (a retry cleans up). */
      readonly mergeCleanup?: 'failed';
    }
  | { readonly status: 'invalid'; readonly field: 'message' | 'name' | 'email' }
  | { readonly status: 'refused'; readonly refusal: GitWriteRefusal }
  | { readonly status: 'permission' }
  | { readonly status: 'error' };

const HEADS = 'refs/heads/';
const unsupported = (
  reason:
    | 'non-utf8-path'
    | 'detached-head'
    | 'unmerged'
    | 'merge-in-progress'
    | 'merge-proposal-open'
    | 'missing-index',
  path?: string,
): GitWriteRefusal =>
  path === undefined
    ? { kind: 'unsupported-write', reason }
    : { kind: 'unsupported-write', reason, path };

type Inspected =
  { readonly state: RepoWriteState } | { readonly refusal: GitWriteRefusal | null };

/** Saves the open project; `false` when the save failed (then a commit would take a stale file). */
async function saved(env: CommitEnv): Promise<boolean> {
  const result = await env.flush();
  return !(typeof result === 'object' && result !== null && 'ok' in result && !result.ok);
}

/** The repository's state and the refusals every commit shares (decision 16). */
async function inspect(env: CommitEnv): Promise<Inspected> {
  let inspected;
  try {
    inspected = await inspectRepoForWrite(
      env.root,
      env.inflate === undefined ? {} : { inflate: env.inflate },
    );
  } catch (error) {
    if (error instanceof GitIndexPathError)
      return { refusal: unsupported('non-utf8-path') };
    throw error;
  }
  if (inspected.status === 'none') return { refusal: null };
  if (inspected.status === 'refused') return { refusal: inspected.refusal };
  const state = await withoutStaleMerge(inspected.state);
  const refusal = shared(env, state);
  return refusal === null ? { state } : { refusal };
}

/**
 * A `MERGE_HEAD` already reachable from `HEAD` is a merge commit whose cleanup failed: the merge
 * files are removed and the state is read as no merge, so a retry never makes a second merge commit.
 */
async function withoutStaleMerge(state: RepoWriteState): Promise<RepoWriteState> {
  const { merge, head } = state;
  if (!merge || head.hash === null) return state;
  if (!(await isAncestor(state.repo, merge.mergeHead, head.hash))) return state;
  await endMerge(state.repo.gitDir, merge.mergeHead).catch(() => undefined);
  return { ...state, merge: null };
}

const mappingPathOf = (env: CommitEnv): string =>
  [...env.projectPath, MAPPING_FILE].join('/');

function shared(env: CommitEnv, state: RepoWriteState): GitWriteRefusal | null {
  const unborn = requireBorn(state);
  if (unborn) return unborn;
  if (state.head.ref === null) return unsupported('detached-head');
  if (state.index === null) return unsupported('missing-index');
  if (state.merge) return mergeRefusal(env, state.merge, state.index);
  const unmerged = state.index.entries.find((entry) => entry.stage !== 0);
  return unmerged ? unsupported('unmerged') : null;
}

/**
 * The path of an unmerged entry the app cannot resolve: any file but an own merge's `mapping.json`,
 * or that file with conflict stages 1 or 3 but no stage 2 (it cannot become stage 0, `resolveMapping`).
 */
function unresolvable(
  unmerged: readonly GitIndex['entries'][number][],
  own: boolean,
  mapping: string,
): string | null {
  const other = unmerged.find((entry) => !own || entry.path !== mapping);
  if (other) return other.path;
  const noOurs = unmerged.length > 0 && !unmerged.some((entry) => entry.stage === 2);
  return noOurs ? (unmerged[0]?.path ?? mapping) : null;
}

/**
 * The refusals of the merge commit (decision 29): another file still unmerged (for a merge made in
 * the terminal, the project's `mapping.json` too: the terminal's `git add` resolves it), the merge
 * proposal still open, or an own merge whose `mapping.json` conflict has no proposal to resolve it.
 */
function mergeRefusal(
  env: CommitEnv,
  merge: MergeInProgress,
  index: GitIndex,
): GitWriteRefusal | null {
  const parsed = parseMergeMessage(merge.message ?? '');
  const mapping = mappingPathOf(env);
  const unmerged = index.entries.filter((entry) => entry.stage !== 0);
  const other = unresolvable(unmerged, parsed.own, mapping);
  if (other !== null) return unsupported('unmerged', other);
  const proposal =
    parsed.proposalId === null ? null : (env.proposal?.(parsed.proposalId) ?? null);
  if (proposal?.status === 'open') return unsupported('merge-proposal-open');
  // The conflict is the session's to resolve through the proposal; with none, Prepare did not finish,
  // unless Conclude merge… removed it and left its resolved line (D32).
  return conflictLeft(unmerged.length, proposal, merge)
    ? unsupported('unmerged', mapping)
    : null;
}

/** An unmerged `mapping.json` that no proposal (and no Conclude merge… line) resolves: Prepare did not finish. */
const conflictLeft = (
  unmerged: number,
  proposal: Proposal | null,
  merge: MergeInProgress,
): boolean => unmerged > 0 && proposal === null && !isConcluded(merge);

/** Conclude merge… already ran: `MERGE_MSG` has the resolved line (D32). */
const isConcluded = (merge: MergeInProgress): boolean =>
  parseMergeResolved(merge.message ?? '') !== null;

/**
 * The index of an own merge with the project's `mapping.json` conflict stages turned into stage 0
 * (ours' entry, stat zero): the staging then hashes the working file, as `git add` does.
 */
function resolveMapping(env: CommitEnv, index: GitIndex): GitIndex {
  const entries = findEntries(index, mappingPathOf(env));
  const ours = entries.find((entry) => entry.stage === 2);
  if (!entries.some((entry) => entry.stage !== 0) || !ours) return index;
  return setEntries(index, [{ ...ours, stage: 0, size: 0, mtimeSec: 0, mtimeNsec: 0 }]);
}

function emptyIndex(): GitIndex {
  return {
    version: 2,
    entries: [],
    cacheTree: null,
    extensions: [],
    droppedExtensions: [],
    checksum: '',
    writeRefusal: null,
  };
}

async function stageFor(env: CommitEnv, state: RepoWriteState, write: boolean) {
  const index = state.index ?? emptyIndex();
  return stageProject({
    root: env.root,
    gitDir: state.repo.gitDir,
    projectPath: env.projectPath,
    index: state.merge ? resolveMapping(env, index) : index,
    fileMode: state.config.fileMode,
    eol: state.config,
    repo: state.repo,
    indexLastModified: await readIndexModified(state.repo.gitDir),
    write,
  });
}

async function headTree(state: RepoWriteState): Promise<string | null> {
  const hash = state.head.hash;
  return hash === null ? null : ((await state.repo.readCommit(hash))?.tree ?? null);
}

/**
 * What a commit would do now, without writing anything: the files it commits (the project's, and
 * what was staged outside), the author prefill and the refusal that would stop it.
 */
export async function planCommit(env: CommitEnv): Promise<CommitPlanResult> {
  try {
    if (!(await saved(env))) return { status: 'error' };
    const checked = await inspect(env);
    if (!('state' in checked)) return planWithout(checked.refusal);
    const { state } = checked;
    const staged = await stageFor(env, state, false);
    if (!staged.ok) return plan(state, [], staged.refusal);
    const changes = await diffIndexAgainstTree(
      state.repo,
      staged.value.index,
      await headTree(state),
    );
    const prefix = env.projectPath.length === 0 ? '' : `${env.projectPath.join('/')}/`;
    const files = changes.map((c) => ({ ...c, outside: !c.path.startsWith(prefix) }));
    // A merge commit is made even when its tree equals `HEAD`'s.
    const merge = state.merge ? await mergePlan(env, state, state.merge) : null;
    return plan(state, files, files.length === 0 && !merge ? nothing() : null, merge);
  } catch (error) {
    reportError('history.commitPlan', error);
    return { status: 'error' };
  }
}

const nothing = (): GitWriteRefusal => ({
  kind: 'unsupported-write',
  reason: 'nothing-to-commit',
});

/** "N conflicts resolved in Mapping": the proposal's changes by decision (`accepted` is theirs', `rejected` ours'). */
function resolvedOf(proposal: Proposal | null): CommitMergePlan['resolved'] {
  if (proposal === null || proposal.changes.length === 0) return null;
  const states = proposal.changes.map((change) => proposal.decisions[change.id]?.state);
  const edited = proposal.changes.filter(
    (change) => proposal.decisions[change.id]?.value !== undefined,
  ).length;
  return {
    total: states.length,
    theirs: states.filter((state) => state === 'accepted').length - edited,
    ours: states.filter((state) => state === 'rejected').length,
    edited,
  };
}

/** The counts Conclude merge… left in `MERGE_MSG` once the proposal's folder was removed (D32); `null` with none. */
function resolvedFromLine(text: string): CommitMergePlan['resolved'] {
  const line = parseMergeResolved(text);
  return line === null || line.total === 0 ? null : line;
}

const withoutComments = (text: string): string =>
  text
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('#'))
    .join('\n')
    .trim();

/** The merge commit's data for the dialog: parents, prefilled message, the proposal's decisions. */
async function mergePlan(
  env: CommitEnv,
  state: RepoWriteState,
  merge: MergeInProgress,
): Promise<CommitMergePlan> {
  const text = merge.message ?? '';
  const parsed = parseMergeMessage(text);
  const head = state.head.hash as string;
  const base = await findMergeBase(state.repo, head, merge.mergeHead);
  const proposal =
    parsed.proposalId === null ? null : (env.proposal?.(parsed.proposalId) ?? null);
  return {
    parents: [head, merge.mergeHead],
    message: withoutComments(text),
    own: parsed.own,
    proposalId: parsed.proposalId,
    resolved: resolvedOf(proposal) ?? resolvedFromLine(text),
    fastForward: base.kind === 'base' && base.hash === head,
  };
}

function planWithout(refusal: GitWriteRefusal | null): CommitPlanResult {
  if (refusal === null) return { status: 'error' };
  return {
    status: 'plan',
    plan: {
      branch: null,
      files: [],
      author: authorPrefill({ userName: null, userEmail: null }),
      gpgSign: false,
      refusal,
      head: null,
      merge: null,
    },
  };
}

function plan(
  state: RepoWriteState,
  files: readonly CommitFile[],
  refusal: GitWriteRefusal | null,
  merge: CommitMergePlan | null = null,
): CommitPlanResult {
  const ref = state.head.ref;
  return {
    status: 'plan',
    plan: {
      branch: ref?.startsWith(HEADS) ? ref.slice(HEADS.length) : null,
      files,
      author: authorPrefill(state.config),
      gpgSign: state.config.gpgSign,
      refusal,
      head: state.head.hash,
      merge,
    },
  };
}

function invalidField(request: CommitRequest): 'message' | 'name' | 'email' | null {
  if (commitSubject(request.message) === '') return 'message';
  return authorError(request.author);
}

/** `ref-moved` when `HEAD` is not where the dialog was opened (`expectedHead`); else `null`. */
function movedRefusal(
  state: RepoWriteState,
  request: CommitRequest,
): GitWriteRefusal | null {
  if (request.expectedHead === undefined || request.expectedHead === state.head.hash) {
    return null;
  }
  return { kind: 'ref-moved', ref: state.head.ref ?? 'HEAD' };
}

/** Runs the commit: checks the input, flushes, stages, writes the objects, the index and the branch. */
export async function runCommit(
  env: CommitEnv,
  request: CommitRequest,
): Promise<CommitOutcome> {
  const field = invalidField(request);
  if (field !== null) return { status: 'invalid', field };
  if (!(await saved(env))) return { status: 'error' };
  const checked = await inspect(env);
  if (!('state' in checked)) {
    return checked.refusal === null
      ? { status: 'error' }
      : { status: 'refused', refusal: checked.refusal };
  }
  const { state } = checked;
  const moved = movedRefusal(state, request);
  if (moved) return { status: 'refused', refusal: moved };
  const staged = await stageFor(env, state, true);
  if (!staged.ok) return { status: 'refused', refusal: staged.refusal };
  const committed = await commitIndex({
    state,
    index: staged.value.index,
    message: request.message,
    author: request.author,
    ...(state.merge ? { mergeHead: state.merge.mergeHead } : {}),
    refOptions: {
      identity: reflogIdentity({
        userName: request.author.name,
        userEmail: request.author.email,
      }),
      logAllRefUpdates: state.config.logAllRefUpdates,
    },
  });
  if (!committed.ok) return { status: 'refused', refusal: committed.refusal };
  rememberAuthor(request.author);
  return committedOutcome(state, committed.value);
}

function committedOutcome(
  state: RepoWriteState,
  value: { readonly hash: string; readonly mergeCleanup?: 'failed' },
): CommitOutcome {
  const ref = state.head.ref ?? '';
  return {
    status: 'committed',
    hash: value.hash,
    branch: ref.slice(HEADS.length),
    merge: state.merge !== null,
    ...(value.mergeCleanup ? { mergeCleanup: value.mergeCleanup } : {}),
  };
}

/** `runCommit` that turns an unexpected failure into the `error` outcome. */
export async function commitSafely(
  env: CommitEnv,
  request: CommitRequest,
): Promise<CommitOutcome> {
  try {
    return await runCommit(env, request);
  } catch (error) {
    if (error instanceof GitIndexPathError) {
      return { status: 'refused', refusal: unsupported('non-utf8-path') };
    }
    reportError('history.commit', error);
    return { status: 'error' };
  }
}

/** Writes the resolved line for `proposal`'s decisions; the refusal, or `null` when it is written. */
async function writeResolvedLine(
  env: CommitEnv,
  proposal: Proposal | null,
): Promise<GitWriteRefusal | null> {
  const resolved = resolvedOf(proposal) ?? { total: 0, theirs: 0, ours: 0, edited: 0 };
  const written = await writeMergeResolved({
    root: env.root,
    resolved,
    ...(env.inflate === undefined ? {} : { inflate: env.inflate }),
  });
  return written.ok ? null : written.refusal;
}

export type ConcludeMergeOutcome =
  | { readonly status: 'concluded' }
  /** The folder is committed (in `HEAD` or `MERGE_HEAD`), or that could not be read: nothing was removed. */
  | { readonly status: 'kept' }
  | { readonly status: 'refused'; readonly refusal: GitWriteRefusal }
  | { readonly status: 'error' };

/** The tree at `path` inside a commit; `null` when a segment is missing, `'unreadable'` when an object is. */
async function treeAt(
  repo: GitRepo,
  commit: string,
  path: readonly string[],
): Promise<string | null | 'unreadable'> {
  let current = (await repo.readCommit(commit))?.tree;
  if (current === undefined) return 'unreadable';
  for (const name of path) {
    const entries = await repo.readTree(current);
    if (entries === null) return 'unreadable';
    const entry = entries.find((e) => e.name === name && e.type === 'tree');
    if (!entry) return null;
    current = entry.hash;
  }
  return current;
}

/** The safe side of decision 14: nothing is deleted, and the reason is reported. */
function unreadableFolder(id: string, why: string): true {
  reportError('history.mergeConcludeCommitted', new Error(`${why}: proposals/${id}`));
  return true;
}

/**
 * Rule 2 (stage #5290, decisions 2 and 14): is the proposal's folder in `HEAD` or, during a merge, in
 * `MERGE_HEAD`? Only a folder in neither is the app's to remove (staged but not committed counts as
 * not committed, decision 12). A read that fails counts as committed: nothing is deleted.
 */
async function isCommittedProposal(env: CommitEnv, id: string): Promise<boolean> {
  try {
    const opened = await openGitRepo(
      env.root,
      env.inflate === undefined ? {} : { inflate: env.inflate },
    );
    if (opened.status !== 'ok') return unreadableFolder(id, opened.status);
    const { repo } = opened;
    const mergeHead = (await readGitFile(repo.gitDir, ['MERGE_HEAD'])) ?? null;
    const path = [...env.projectPath, 'proposals', id];
    const commits = [(await repo.readHead()).hash];
    // An octopus merge writes one hash per line.
    if (mergeHead !== null) {
      commits.push(
        ...new TextDecoder()
          .decode(mergeHead)
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l !== ''),
      );
    }
    for (const commit of commits) {
      if (commit === null) continue;
      const found = await treeAt(repo, commit, path);
      if (found === 'unreadable') return unreadableFolder(id, found);
      if (found !== null) return true;
    }
    return false;
  } catch (error) {
    reportError('history.mergeConcludeCommitted', error);
    return true;
  }
}

/**
 * Conclude merge…, after the decisions were applied (stage #5229, D32): puts the `# Mapping merge
 * resolved:` line in `MERGE_MSG` with the proposal's counts, then removes the proposal's folder, so it
 * never enters the merge commit. The line goes first: an interrupted run leaves the folder, which a
 * retry removes, and the commit plan never loses the counts. A proposal still open is refused.
 */
export async function concludeMerge(
  env: CommitEnv,
  proposalId: string,
  remove: (id: string) => Promise<{ readonly ok: boolean }>,
  /** `false` for a merge started in the terminal: its `MERGE_MSG` stays as git wrote it (D33). */
  writeLine = true,
): Promise<ConcludeMergeOutcome> {
  const proposal = env.proposal?.(proposalId) ?? null;
  if (proposal?.status === 'open') {
    return { status: 'refused', refusal: unsupported('merge-proposal-open') };
  }
  // Already gone (a retry): the line holds the counts and there is nothing left to remove.
  if (proposal === null) return { status: 'concluded' };
  const refusal = writeLine ? await writeResolvedLine(env, proposal) : null;
  if (refusal !== null) return { status: 'refused', refusal };
  return removeUncommitted(env, proposalId, remove);
}

/** Rule 2: a committed folder is never removed by the app; the resolved line is written before this. */
async function removeUncommitted(
  env: CommitEnv,
  proposalId: string,
  remove: (id: string) => Promise<{ readonly ok: boolean }>,
): Promise<ConcludeMergeOutcome> {
  if (await isCommittedProposal(env, proposalId)) return { status: 'kept' };
  return (await remove(proposalId)).ok ? { status: 'concluded' } : { status: 'error' };
}
