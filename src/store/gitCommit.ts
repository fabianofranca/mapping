import type { DirectoryHandleLike } from '../storage/folder';
import { diffIndexAgainstTree, commitIndex, commitSubject } from '../storage/git/commit';
import { GitIndexPathError, type GitWriteRefusal } from '../storage/git/errors';
import { readIndexModified } from '../storage/git/gitFiles';
import type { GitIndex } from '../storage/git/gitIndex';
import type { Inflate } from '../storage/git/inflate';
import {
  inspectRepoForWrite,
  requireBorn,
  type RepoWriteState,
} from '../storage/git/repoState';
import { stageProject } from '../storage/git/stage';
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
}

export type CommitPlanResult =
  { readonly status: 'plan'; readonly plan: CommitPlan } | { readonly status: 'error' };

export interface CommitRequest {
  readonly message: string;
  readonly author: { readonly name: string; readonly email: string };
}

export type CommitOutcome =
  | { readonly status: 'committed'; readonly hash: string; readonly branch: string }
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
    | 'missing-index',
): GitWriteRefusal => ({ kind: 'unsupported-write', reason });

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
  const { state } = inspected;
  const refusal = shared(state);
  return refusal === null ? { state } : { refusal };
}

function shared(state: RepoWriteState): GitWriteRefusal | null {
  const unborn = requireBorn(state);
  if (unborn) return unborn;
  if (state.head.ref === null) return unsupported('detached-head');
  if (state.merge) return unsupported('merge-in-progress');
  if (state.index === null) return unsupported('missing-index');
  if (state.index?.entries.some((entry) => entry.stage !== 0))
    return unsupported('unmerged');
  return null;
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
  return stageProject({
    root: env.root,
    gitDir: state.repo.gitDir,
    projectPath: env.projectPath,
    index: state.index ?? emptyIndex(),
    fileMode: state.config.fileMode,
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
    return plan(state, files, files.length === 0 ? nothing() : null);
  } catch (error) {
    reportError('history.commitPlan', error);
    return { status: 'error' };
  }
}

const nothing = (): GitWriteRefusal => ({
  kind: 'unsupported-write',
  reason: 'nothing-to-commit',
});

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
    },
  };
}

function plan(
  state: RepoWriteState,
  files: readonly CommitFile[],
  refusal: GitWriteRefusal | null,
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
    },
  };
}

function invalidField(request: CommitRequest): 'message' | 'name' | 'email' | null {
  if (commitSubject(request.message) === '') return 'message';
  return authorError(request.author);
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
  const staged = await stageFor(env, state, true);
  if (!staged.ok) return { status: 'refused', refusal: staged.refusal };
  const committed = await commitIndex({
    state,
    index: staged.value.index,
    message: request.message,
    author: request.author,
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
  const ref = state.head.ref ?? '';
  return {
    status: 'committed',
    hash: committed.value.hash,
    branch: ref.slice(HEADS.length),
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
