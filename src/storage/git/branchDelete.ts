import type { DirectoryHandleLike } from '../folder';
import { checkedOutElsewhere, listBranches } from './branches';
import { decodeConfig, hasBranchSection, type ConfigSettings } from './config';
import type { GitWriteRefusal, GitWriteResult } from './errors';
import { readGitFile, withLock } from './gitFiles';
import type { Inflate } from './inflate';
import { uniqueCommits } from './mergeBase';
import {
  createBranch,
  deleteRef,
  readHeadFresh,
  readRefFresh,
  type RefWriteOptions,
} from './refs';
import { inspectRepoForWrite } from './repoState';

/**
 * Deleting a local branch and putting it back (decisions 8 to 10, 22 and 23 of stage #5063). A delete
 * equals `git branch -D <name>`: the ref (loose or packed), the branch's reflog and its
 * `[branch "<name>"]` section of `.git/config`; a remote is never touched. The browser refuses a
 * write to `.git/config` (decision 22 of #4514), so a branch that has a section is refused in the plan
 * (`config-write`) and the write never edits the config. The plan reads the repository and refuses
 * what git would refuse; the write checks everything again under the locks, with the tip the plan read
 * as the compare-and-swap value, and writes nothing when anything differs.
 */

const HEADS = 'refs/heads/';
/** Commits listed per branch: past this the dialog says "and N more" with the walk capped. */
export const UNREACHED_CAP = 1000;

/** The commits only this branch reaches (`git rev-list <name> --not <every other branch>`), newest first. */
export interface Unreached {
  readonly commits: readonly string[];
  /** The list stopped at the cap: there are more. */
  readonly capped: boolean;
  /** The history was cut (a shallow clone, a missing commit): treated as "has commits only it reaches". */
  readonly cut: boolean;
}

export interface DeletePlan {
  readonly name: string;
  readonly ref: string;
  /** The compare-and-swap value of the write. */
  readonly tip: string;
  readonly unreached: Unreached;
  /**
   * The remote `branch.<name>.remote` names, for the `git push <remote> --delete` command. A branch
   * with a remote has a config section, which the plan refuses, so a plan never has one: `null`.
   */
  readonly remote: string | null;
}

/** Does the branch have commits no other ref reaches (the danger path)? */
export function hasUnreached(plan: Pick<DeletePlan, 'unreached'>): boolean {
  const { commits, cut } = plan.unreached;
  return commits.length > 0 || cut;
}

export type DeletePlanResult =
  | {
      readonly status: 'plan';
      readonly plan: DeletePlan;
      /** The repository's settings, for the reflog identity of a write that follows. */
      readonly config: ConfigSettings;
    }
  | { readonly status: 'refused'; readonly refusal: GitWriteRefusal }
  | { readonly status: 'missing' }
  | { readonly status: 'none' };

/** What Undo needs: the branch and its tip. */
export interface DeletedBranch {
  readonly name: string;
  readonly tip: string;
}

const unsupported = (
  reason:
    | 'current-branch'
    | 'checked-out-elsewhere'
    | 'merge-in-progress'
    | 'config-write'
    | 'non-utf8-config',
): GitWriteRefusal => ({ kind: 'unsupported-write', reason });

/** A `<file>.lock` that exists (a terminal git is working): the write stops with `locked`. */
async function lockedFile(
  git: DirectoryHandleLike,
  files: readonly (readonly string[])[],
): Promise<GitWriteRefusal | null> {
  for (const path of files) {
    if ((await readGitFile(git, path)) !== null) {
      return { kind: 'locked', file: path.join('/') };
    }
  }
  return null;
}

const locksOf = (ref: string): (readonly string[])[] => [
  [...ref.split('/').slice(0, -1), `${ref.split('/').pop() ?? ''}.lock`],
  ['packed-refs.lock'],
];

/** What git refuses for this branch right now, `null` when none: HEAD, a worktree, a merge, a lock. */
async function refusalFor(
  git: DirectoryHandleLike,
  ref: string,
): Promise<GitWriteRefusal | null> {
  if ((await readHeadFresh(git)).ref === ref) return unsupported('current-branch');
  if ((await checkedOutElsewhere(git)).has(ref))
    return unsupported('checked-out-elsewhere');
  if ((await readGitFile(git, ['MERGE_HEAD'])) !== null) {
    return unsupported('merge-in-progress');
  }
  return lockedFile(git, locksOf(ref));
}

/**
 * Does `.git/config` have a `[branch "<name>"]` section? `null`: the config is not valid UTF-8 (the
 * section search works on text, so it is refused instead of read as if it had no section).
 */
async function hasSection(
  git: DirectoryHandleLike,
  name: string,
): Promise<boolean | null> {
  const text = decodeConfig(await readGitFile(git, ['config']));
  return text === null ? null : hasBranchSection(text, name);
}

/**
 * Plans the delete of the local branch `name` against the repository as it is now (decisions 8, 10
 * and 22). Writes nothing and asks no permission. Refuses the current branch, a branch checked out in
 * a linked worktree, a merge in progress, a lock (`index.lock`, `refs/heads/<name>.lock`,
 * `packed-refs.lock`) and a branch with a `[branch]` section (the app never writes `.git/config`).
 */
export async function planDelete(
  root: DirectoryHandleLike,
  name: string,
  options: { readonly inflate?: Inflate } = {},
): Promise<DeletePlanResult> {
  const inspected = await inspectRepoForWrite(
    root,
    options.inflate === undefined ? {} : { inflate: options.inflate },
  );
  if (inspected.status === 'none') return { status: 'none' };
  if (inspected.status === 'refused') {
    return { status: 'refused', refusal: inspected.refusal };
  }
  const { repo } = inspected.state;
  const ref = `${HEADS}${name}`;
  const list = await listBranches(repo);
  const branch = list.local.find((b) => b.name === name);
  if (!branch) return { status: 'missing' };
  const blocked = await refusalFor(repo.gitDir, ref);
  if (blocked) return { status: 'refused', refusal: blocked };
  const section = await hasSection(repo.gitDir, name);
  if (section === null) {
    return { status: 'refused', refusal: unsupported('non-utf8-config') };
  }
  // The browser refuses a write to `.git/config`: a branch with a section cannot be deleted here.
  if (section) return { status: 'refused', refusal: unsupported('config-write') };
  const others = [
    ...list.local.filter((b) => b.name !== name).map((b) => b.hash),
    ...list.remotes.flatMap((r) => r.branches.map((b) => b.hash)),
  ];
  const found = await uniqueCommits(repo, others, branch.hash, UNREACHED_CAP);
  return {
    status: 'plan',
    plan: {
      name,
      ref,
      tip: branch.hash,
      unreached: { commits: found.commits, capped: found.capped, cut: found.cut },
      remote: null,
    },
    config: inspected.state.config,
  };
}

export interface DeleteWriteRequest {
  /** The folder that holds `.git`. */
  readonly root: DirectoryHandleLike;
  readonly plan: DeletePlan;
  readonly options: RefWriteOptions;
  readonly inflate?: Inflate;
}

/**
 * The delete under `index.lock`: the checks again, then the ref delete. The config is never written
 * (decision 24 of #4514), so the delete is one step and never half-happens.
 */
async function deleteUnderLock(
  git: DirectoryHandleLike,
  plan: DeletePlan,
): Promise<GitWriteResult<DeletedBranch>> {
  const blocked = await refusalFor(git, plan.ref);
  if (blocked) return { ok: false, refusal: blocked };
  const section = await hasSection(git, plan.name);
  if (section !== false) {
    return {
      ok: false,
      refusal: unsupported(section === null ? 'non-utf8-config' : 'config-write'),
    };
  }
  const deleted = await deleteRef(git, plan.ref, plan.tip);
  return deleted.ok ? { ok: true, value: { name: plan.name, tip: plan.tip } } : deleted;
}

/**
 * Deletes the planned branch (decision 23): the checks again, then `deleteRef` (the loose file, the
 * packed line, the reflog, the empty folders), all under the app's `index.lock`. Nothing is written when anything differs from the plan (`ref-moved`, `locked`,
 * a branch that became current).
 */
export async function deleteBranchWrite(
  request: DeleteWriteRequest,
): Promise<GitWriteResult<DeletedBranch>> {
  const inspected = await inspectRepoForWrite(
    request.root,
    request.inflate === undefined ? {} : { inflate: request.inflate },
  );
  if (inspected.status === 'none')
    return { ok: false, refusal: unsupported('merge-in-progress') };
  if (inspected.status === 'refused') return { ok: false, refusal: inspected.refusal };
  const git = inspected.state.repo.gitDir;
  return withLock<DeletedBranch>(git, ['index'], () =>
    deleteUnderLock(git, request.plan),
  );
}

export interface RestoreRequest {
  readonly root: DirectoryHandleLike;
  readonly deleted: DeletedBranch;
  readonly options: RefWriteOptions;
  readonly inflate?: Inflate;
}

/**
 * Undo (decision 23): recreates the branch at its old tip (`ref-moved` when the name is taken) with
 * the reflog line `branch: Created from <hash>`. The old reflog is not restored (git cannot either);
 * a branch with a config section is never deleted here, so there is no section to put back.
 */
export async function restoreBranch(request: RestoreRequest): Promise<GitWriteResult> {
  const inspected = await inspectRepoForWrite(
    request.root,
    request.inflate === undefined ? {} : { inflate: request.inflate },
  );
  if (inspected.status === 'none')
    return { ok: false, refusal: unsupported('merge-in-progress') };
  if (inspected.status === 'refused') return { ok: false, refusal: inspected.refusal };
  const git = inspected.state.repo.gitDir;
  const { name, tip } = request.deleted;
  return withLock<void>(git, ['index'], async () => {
    if ((await readRefFresh(git, `${HEADS}${name}`)) !== null) {
      return { ok: false, refusal: { kind: 'ref-moved', ref: `${HEADS}${name}` } };
    }
    return createBranch(git, {
      name,
      hash: tip,
      start: tip,
      switchFrom: null,
      options: request.options,
    });
  });
}
