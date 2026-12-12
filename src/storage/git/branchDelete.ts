import type { DirectoryHandleLike } from '../folder';
import { checkedOutElsewhere, listBranches } from './branches';
import {
  decodeConfig,
  parseGitConfig,
  withoutBranchSection,
  type ConfigSettings,
} from './config';
import type { GitWriteRefusal, GitWriteResult } from './errors';
import { readGitFile, withLock, writeConfigUnder, writeGitFileUnder } from './gitFiles';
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
 * `[branch "<name>"]` section of `.git/config`; a remote is never touched. The plan reads the
 * repository and refuses what git would refuse; the write checks everything again under the locks,
 * with the tip the plan read as the compare-and-swap value, and writes nothing when anything differs.
 */

const HEADS = 'refs/heads/';
/** Commits listed per branch: past this the dialog says "and N more" with the walk capped. */
export const UNREACHED_CAP = 1000;
const encoder = new TextEncoder();

function unsupportedConfig(): { ok: false; refusal: GitWriteRefusal } {
  return {
    ok: false,
    refusal: { kind: 'unsupported-write', reason: 'non-utf8-config' },
  };
}
const decoder = new TextDecoder();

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
  /** The remote `branch.<name>.remote` names, for the `git push <remote> --delete` command; `null` when none. */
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

/** What Undo needs: the branch, its tip, and the config section the delete removed (`null`: none). */
export interface DeletedBranch {
  readonly name: string;
  readonly tip: string;
  readonly section: string | null;
}

const unsupported = (
  reason: 'current-branch' | 'checked-out-elsewhere' | 'merge-in-progress',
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
  ['config.lock'],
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

/** The remote `[branch "<name>"]` names, or `null`. */
async function trackedRemote(
  git: DirectoryHandleLike,
  name: string,
): Promise<string | null> {
  const bytes = await readGitFile(git, ['config']);
  const value = parseGitConfig(bytes ? decoder.decode(bytes) : '').get(
    'branch',
    name,
    'remote',
  );
  // `.` is a local upstream: there is no remote branch to delete.
  return value === undefined || value === null || value === '' || value === '.'
    ? null
    : value;
}

/**
 * Plans the delete of the local branch `name` against the repository as it is now (decisions 8, 10
 * and 22). Writes nothing and asks no permission. Refuses the current branch, a branch checked out in
 * a linked worktree, a merge in progress and a lock (`index.lock`, `refs/heads/<name>.lock`,
 * `packed-refs.lock`, `config.lock`).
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
      remote: await trackedRemote(repo.gitDir, name),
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

/** Puts the config back as the app read it (best effort: the file is only there when a write got through). */
async function restoreConfig(
  git: DirectoryHandleLike,
  before: Uint8Array | null,
): Promise<void> {
  if (before === null) return;
  await writeGitFileUnder(git, ['config'], before).catch(() => undefined);
}

/**
 * The delete under `index.lock`. The config edit goes **first**: it is the write Chrome may refuse
 * (a throw leaves everything as it was, so "Nothing was changed" is true), and the ref delete that
 * follows puts the section back when it fails, so a delete never half-happens.
 */
async function deleteUnderLock(
  git: DirectoryHandleLike,
  plan: DeletePlan,
): Promise<GitWriteResult<DeletedBranch>> {
  const blocked = await refusalFor(git, plan.ref);
  if (blocked) return { ok: false, refusal: blocked };
  const config = await readGitFile(git, ['config']);
  const text = decodeConfig(config);
  if (text === null) return unsupportedConfig();
  const edited = withoutBranchSection(text, plan.name);
  if (edited.removed !== null) {
    const written = await writeConfigUnder(git, config, encoder.encode(edited.text));
    if (!written.ok) return written;
  }
  const done = (): GitWriteResult<DeletedBranch> => ({
    ok: true,
    value: { name: plan.name, tip: plan.tip, section: edited.removed },
  });
  try {
    const deleted = await deleteRef(git, plan.ref, plan.tip);
    if (deleted.ok) return done();
    if (edited.removed !== null) await restoreConfig(git, config);
    return deleted;
  } catch (error) {
    if (edited.removed !== null) await restoreConfig(git, config);
    throw error;
  }
}

/**
 * Deletes the planned branch (decision 23): the checks again, then `deleteRef` (the loose file, the
 * packed line, the reflog, the empty folders) and the config section, all under the app's
 * `index.lock`. Nothing is written when anything differs from the plan (`ref-moved`, `locked`,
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

/** `text` with the removed section appended back (an earlier section of that header is dropped first). */
function withRestoredSection(text: string, name: string, removed: string): string {
  const base = withoutBranchSection(text, name).text;
  const sep = base === '' || base.endsWith('\n') ? '' : '\n';
  return `${base}${sep}${removed}`;
}

/**
 * Undo (decision 23): recreates the branch at its old tip (`ref-moved` when the name is taken) with
 * the reflog line `branch: Created from <hash>` and puts the removed config section back. The old
 * reflog is not restored (git cannot either).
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
  const { name, tip, section } = request.deleted;
  return withLock<void>(git, ['index'], async () => {
    const locked = section === null ? null : await lockedFile(git, [['config.lock']]);
    if (locked) return { ok: false, refusal: locked };
    if ((await readRefFresh(git, `${HEADS}${name}`)) !== null) {
      return { ok: false, refusal: { kind: 'ref-moved', ref: `${HEADS}${name}` } };
    }
    const config = await readGitFile(git, ['config']);
    const configText = decodeConfig(config);
    if (configText === null) return unsupportedConfig();
    const made = await createBranch(git, {
      name,
      hash: tip,
      start: tip,
      switchFrom: null,
      options: request.options,
    });
    if (!made.ok || section === null) return made;
    const text = withRestoredSection(configText, name, section);
    // No half-made undo: the branch is not there without its tracking section.
    const dropBranch = (): Promise<unknown> =>
      deleteRef(git, `${HEADS}${name}`, tip).catch(() => undefined);
    try {
      const written = await writeConfigUnder(git, config, encoder.encode(text));
      if (!written.ok) await dropBranch();
      return written;
    } catch (error) {
      await dropBranch();
      throw error;
    }
  });
}
