import type { DirectoryHandleLike } from '../storage/folder';
import {
  branchNameError,
  listBranches,
  type BranchNameError,
} from '../storage/git/branches';
import type { GitWriteRefusal } from '../storage/git/errors';
import type { Inflate } from '../storage/git/inflate';
import { createBranch, readHeadFresh } from '../storage/git/refs';
import {
  inspectRepoForWrite,
  requireBorn,
  type RepoWriteState,
} from '../storage/git/repoState';
import { reportError } from '../utils/report';
import { reflogIdentity } from './gitIdentity';

// "New branch" (stage #4763, GW2): the checks and the write behind `GitHistory.createBranch`. The
// caller has already asked for the write permission (it needs the click's user activation).

export interface NewBranchRequest {
  readonly name: string;
  readonly from:
    { readonly kind: 'current' } | { readonly kind: 'commit'; readonly hash: string };
  /** Honored only from the current commit: another commit never switches. */
  readonly switchTo: boolean;
}

export type NewBranchOutcome =
  | { readonly status: 'created'; readonly name: string; readonly switched: boolean }
  | { readonly status: 'invalid'; readonly error: BranchNameError }
  | { readonly status: 'refused'; readonly refusal: GitWriteRefusal }
  | { readonly status: 'permission' }
  | { readonly status: 'error' };

export interface NewBranchEnv {
  /** The folder that holds `.git`. */
  readonly root: DirectoryHandleLike;
  readonly inflate: Inflate | undefined;
  /** The hashes of the listed rows: a commit to start from must be one of them. */
  readonly listed: ReadonlySet<string>;
}

const ERROR: NewBranchOutcome = { status: 'error' };

type Writable =
  { readonly state: RepoWriteState } | { readonly outcome: NewBranchOutcome };

async function inspect(env: NewBranchEnv): Promise<Writable> {
  const inspected = await inspectRepoForWrite(
    env.root,
    env.inflate === undefined ? {} : { inflate: env.inflate },
  );
  if (inspected.status === 'none') return { outcome: ERROR };
  if (inspected.status === 'refused') {
    return { outcome: { status: 'refused', refusal: inspected.refusal } };
  }
  const refusal = requireBorn(inspected.state);
  return refusal === null
    ? { state: inspected.state }
    : { outcome: { status: 'refused', refusal } };
}

/** The commit the branch starts at, and the reflog's name for it; `null` when it is not usable. */
function startOf(
  request: NewBranchRequest,
  env: NewBranchEnv,
  headHash: string | null,
): { hash: string; label: string } | null {
  if (request.from.kind === 'current') {
    return headHash === null ? null : { hash: headHash, label: 'HEAD' };
  }
  const { hash } = request.from;
  return env.listed.has(hash) ? { hash, label: hash } : null;
}

/** Runs the checks, then the write; the outcome says what the window shows. */
export async function runNewBranch(
  env: NewBranchEnv,
  request: NewBranchRequest,
): Promise<NewBranchOutcome> {
  const checked = await inspect(env);
  if ('outcome' in checked) return checked.outcome;
  const { state } = checked;
  const taken = (await listBranches(state.repo)).local.map((b) => b.name);
  const invalid = branchNameError(request.name, taken);
  if (invalid !== null) return { status: 'invalid', error: invalid };
  const head = await readHeadFresh(state.repo.gitDir);
  const start = startOf(request, env, head.hash);
  if (start === null) return ERROR;
  const switched = request.switchTo && request.from.kind === 'current';
  const written = await createBranch(state.repo.gitDir, {
    name: request.name,
    hash: start.hash,
    start: start.label,
    switchFrom: switched ? head : null,
    options: {
      identity: reflogIdentity(state.config),
      logAllRefUpdates: state.config.logAllRefUpdates,
    },
  });
  if (!written.ok) return { status: 'refused', refusal: written.refusal };
  return { status: 'created', name: request.name, switched };
}

/** `runNewBranch` that turns an unexpected failure into the `error` outcome. */
export async function newBranchSafely(
  env: NewBranchEnv,
  request: NewBranchRequest,
): Promise<NewBranchOutcome> {
  try {
    return await runNewBranch(env, request);
  } catch (error) {
    reportError('history.newBranch', error);
    return ERROR;
  }
}
