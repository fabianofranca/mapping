import type { DirectoryHandleLike } from '../storage/folder';
import {
  branchNameError,
  listBranches,
  type BranchNameError,
} from '../storage/git/branches';
import {
  deleteBranchWrite,
  hasUnreached,
  planDelete,
  restoreBranch,
  type DeletePlan,
  type DeletedBranch,
} from '../storage/git/branchDelete';
import type { ConfigSettings } from '../storage/git/config';
import type { GitWriteRefusal } from '../storage/git/errors';
import type { Inflate } from '../storage/git/inflate';
import type { RefClock, RefWriteOptions } from '../storage/git/refs';
import { inspectRepoForWrite, requireBorn } from '../storage/git/repoState';
import { reportError } from '../utils/report';
import { branchNotice } from './banners';
import { reflogIdentity } from './gitIdentity';

// Delete branch (stage #5063, BR5, decisions 8, 9, 23 to 25): the flow behind `GitHistory.planDelete`,
// `deleteBranch` and `undoDelete`: plan, the person's confirmation for commits only the branch reaches,
// the write, the notice with Undo. The caller has already asked for the write permission (it needs the
// click's user activation). The project is not touched: a delete never changes the working tree.

export interface BranchDeleteEnv {
  /** The folder that holds `.git`. */
  readonly root: DirectoryHandleLike;
  readonly inflate: Inflate | undefined;
  readonly now?: () => RefClock;
}

export type DeleteOutcome =
  /** Planning only: what the dialog shows (plain when `plan.unreached` is empty, danger otherwise). */
  | { readonly status: 'plan'; readonly plan: DeletePlan }
  | { readonly status: 'deleted'; readonly branch: string; readonly tip: string }
  /** Commits only this branch reaches and no **Delete anyway**: nothing was written. */
  | { readonly status: 'unreached'; readonly plan: DeletePlan }
  | { readonly status: 'missing' }
  | { readonly status: 'refused'; readonly refusal: GitWriteRefusal }
  | { readonly status: 'permission' }
  | { readonly status: 'error' };

export type UndoOutcome =
  | { readonly status: 'restored'; readonly branch: string }
  /** The name clashes with a branch made meanwhile (New branch's rules). */
  | { readonly status: 'invalid'; readonly error: BranchNameError }
  | { readonly status: 'refused'; readonly refusal: GitWriteRefusal }
  | { readonly status: 'permission' }
  | { readonly status: 'error' };

const ERROR = { status: 'error' } as const;

const optionsOf = (env: BranchDeleteEnv, config: ConfigSettings): RefWriteOptions => ({
  identity: reflogIdentity(config),
  logAllRefUpdates: config.logAllRefUpdates,
  ...(env.now === undefined ? {} : { now: env.now }),
});

const inflateOf = (env: BranchDeleteEnv): { readonly inflate?: Inflate } =>
  env.inflate === undefined ? {} : { inflate: env.inflate };

/** What deleting `name` needs from the person, or why it refuses; writes nothing. */
export async function planDeleteOutcome(
  env: BranchDeleteEnv,
  name: string,
): Promise<DeleteOutcome> {
  const planned = await planDelete(env.root, name, inflateOf(env));
  switch (planned.status) {
    case 'plan':
      return { status: 'plan', plan: planned.plan };
    case 'refused':
      return { status: 'refused', refusal: planned.refusal };
    case 'missing':
      return { status: 'missing' };
    case 'none':
      return ERROR;
  }
}

/**
 * Deletes the branch as the person chose. `tip` is the tip the dialog showed: a branch that moved
 * since refuses `ref-moved`. A branch with commits only it reaches needs `confirmUnreached`.
 */
export async function runDelete(
  env: BranchDeleteEnv,
  name: string,
  confirmUnreached: boolean,
  tip?: string,
): Promise<DeleteOutcome> {
  const planned = await planDelete(env.root, name, inflateOf(env));
  if (planned.status === 'refused')
    return { status: 'refused', refusal: planned.refusal };
  if (planned.status === 'missing') return { status: 'missing' };
  if (planned.status === 'none') return ERROR;
  const { plan } = planned;
  if (tip !== undefined && plan.tip !== tip) {
    return {
      status: 'refused',
      refusal: { kind: 'ref-moved', ref: plan.ref },
    };
  }
  if (hasUnreached(plan) && !confirmUnreached) return { status: 'unreached', plan };
  const written = await deleteBranchWrite({
    root: env.root,
    plan,
    options: optionsOf(env, planned.config),
    ...inflateOf(env),
  });
  if (!written.ok) return { status: 'refused', refusal: written.refusal };
  branchNotice.value = {
    kind: 'deleted',
    branch: written.value.name,
    tip: written.value.tip,
    section: written.value.section,
  };
  return { status: 'deleted', branch: plan.name, tip: plan.tip };
}

/** `runDelete` that turns an unexpected failure into the `error` outcome. */
export async function deleteSafely(
  env: BranchDeleteEnv,
  name: string,
  confirmUnreached: boolean,
  tip?: string,
): Promise<DeleteOutcome> {
  try {
    return await runDelete(env, name, confirmUnreached, tip);
  } catch (error) {
    reportError('history.deleteBranch', error);
    return ERROR;
  }
}

/** Undo (decision 23): the branch comes back at its old tip, with its config section. */
export async function runUndo(
  env: BranchDeleteEnv,
  deleted: DeletedBranch,
): Promise<UndoOutcome> {
  const inspected = await inspectRepoForWrite(env.root, inflateOf(env));
  if (inspected.status === 'none') return ERROR;
  if (inspected.status === 'refused')
    return { status: 'refused', refusal: inspected.refusal };
  const unborn = requireBorn(inspected.state);
  if (unborn !== null) return { status: 'refused', refusal: unborn };
  // The notice outlives the project: a tip this repository does not have is another repository's.
  if ((await inspected.state.repo.readCommit(deleted.tip)) === null) return ERROR;
  const list = await listBranches(inspected.state.repo);
  const clash = branchNameError(
    deleted.name,
    list.local.map((b) => b.name),
  );
  if (clash !== null) return { status: 'invalid', error: clash };
  const written = await restoreBranch({
    root: env.root,
    deleted,
    options: optionsOf(env, inspected.state.config),
    ...inflateOf(env),
  });
  if (!written.ok) return { status: 'refused', refusal: written.refusal };
  return { status: 'restored', branch: deleted.name };
}

/** `runUndo` that turns an unexpected failure into the `error` outcome. */
export async function undoSafely(
  env: BranchDeleteEnv,
  deleted: DeletedBranch,
): Promise<UndoOutcome> {
  try {
    return await runUndo(env, deleted);
  } catch (error) {
    reportError('history.undoDelete', error);
    return ERROR;
  }
}
