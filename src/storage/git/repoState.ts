import type { DirectoryHandleLike } from '../folder';
import { parseGitConfig, readConfigSettings, type ConfigSettings } from './config';
import type { GitUnsupportedReason, GitWriteReason, GitWriteRefusal } from './errors';
import { readGitFile } from './gitFiles';
import { readIndex, type GitIndex } from './gitIndex';
import { sha1, type Sha1 } from './hash';
import type { Inflate } from './inflate';
import { openGitRepo, type GitHead, type GitRepo } from './repo';

/**
 * Is the repository one the app may write (decision 7 of stage #4763)? Every write refuses, with
 * its reason, when `index.lock` exists, a rebase, cherry-pick, revert, bisect or sequencer is in
 * progress, the repository is bare, uses reftable or a sparse checkout (or an index entry has
 * `skip-worktree`), or the reader refuses it (worktree, alternates, SHA-256, pack index v1). A merge
 * in progress (`MERGE_HEAD`) is not a refusal: the state carries it (decision 28). A refusal is a
 * typed result; a corrupt file is still a `GitFormatError` throw.
 */

export interface MergeInProgress {
  /** The commit being merged (`MERGE_HEAD`). */
  readonly mergeHead: string;
  /** `MERGE_MSG`, `null` when absent. */
  readonly message: string | null;
  /** `MERGE_MODE` (`no-ff`, or empty), `null` when absent. */
  readonly mode: string | null;
}

export interface RepoWriteState {
  readonly repo: GitRepo;
  readonly config: ConfigSettings;
  readonly head: GitHead;
  /** `HEAD` names a branch with no commits yet. */
  readonly unborn: boolean;
  /** `null` when there is no `.git/index` (a repository with nothing staged). */
  readonly index: GitIndex | null;
  readonly merge: MergeInProgress | null;
}

export type RepoWriteInspection =
  | { readonly status: 'none' }
  | { readonly status: 'refused'; readonly refusal: GitWriteRefusal }
  | { readonly status: 'ok'; readonly state: RepoWriteState };

export interface InspectRepoOptions {
  readonly inflate?: Inflate;
  readonly sha1?: Sha1;
}

const decoder = new TextDecoder();

const refuse = (reason: GitWriteReason): RepoWriteInspection => ({
  status: 'refused',
  refusal: { kind: 'unsupported-write', reason },
});

function isMissing(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotFoundError' || name === 'TypeMismatchError';
}

/** Does `name` exist in `dir`, as a file or a folder? */
async function exists(dir: DirectoryHandleLike, name: string): Promise<boolean> {
  for (const probe of [
    () => dir.getFileHandle(name),
    () => dir.getDirectoryHandle(name),
  ]) {
    try {
      await probe();
      return true;
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
  return false;
}

/** In-progress operations, in the order they are reported. */
const OPERATIONS: readonly (readonly [string, GitWriteReason])[] = [
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
  ['BISECT_LOG', 'bisect'],
  ['sequencer', 'sequencer'],
];

async function operationInProgress(
  git: DirectoryHandleLike,
): Promise<GitWriteReason | null> {
  if (await exists(git, 'index.lock')) return 'index-lock';
  for (const [name, reason] of OPERATIONS) {
    if (await exists(git, name)) return reason;
  }
  return null;
}

function configReason(config: ConfigSettings): GitWriteReason | null {
  if (config.bare) return 'bare';
  if (config.refStorage.toLowerCase() !== 'files') return 'reftable';
  if (config.sparseCheckout) return 'sparse-checkout';
  return null;
}

async function readText(git: DirectoryHandleLike, name: string): Promise<string | null> {
  const bytes = await readGitFile(git, [name]);
  return bytes ? decoder.decode(bytes) : null;
}

async function readMerge(git: DirectoryHandleLike): Promise<MergeInProgress | null> {
  const head = await readText(git, 'MERGE_HEAD');
  const mergeHead = head?.split('\n')[0]?.trim();
  if (!mergeHead) return null;
  const mode = await readText(git, 'MERGE_MODE');
  return {
    mergeHead,
    message: await readText(git, 'MERGE_MSG'),
    mode: mode === null ? null : mode.trim(),
  };
}

const UNSUPPORTED: Record<GitUnsupportedReason, GitWriteReason> = {
  worktree: 'worktree',
  alternates: 'alternates',
  sha256: 'sha256',
  'index-v1': 'index-v1',
};

/**
 * Inspects the repository whose `.git` is in `dir`. Checks, in order: the reader's refusals, the
 * index lock, in-progress operations, the config, then `skip-worktree` in the index. An unborn
 * branch is reported as ok (`unborn: true`): New branch, commit and merge call `requireBorn`.
 */
export async function inspectRepoForWrite(
  dir: DirectoryHandleLike,
  options: InspectRepoOptions = {},
): Promise<RepoWriteInspection> {
  const opened = await openGitRepo(
    dir,
    options.inflate ? { inflate: options.inflate } : {},
  );
  if (opened.status === 'none') return { status: 'none' };
  if (opened.status === 'unsupported') return refuse(UNSUPPORTED[opened.reason]);
  return inspectOpened(opened.repo, options);
}

async function inspectOpened(
  repo: GitRepo,
  options: InspectRepoOptions,
): Promise<RepoWriteInspection> {
  const git = repo.gitDir;
  const operation = await operationInProgress(git);
  if (operation) return refuse(operation);
  // `git sparse-checkout init` writes `core.sparseCheckout` to `config.worktree`, which wins.
  // Git reads `config.worktree` only when `extensions.worktreeConfig` is true; else it is stale.
  const main = (await readText(git, 'config')) ?? '';
  const useWorktree = parseGitConfig(main).getBool('extensions', null, 'worktreeConfig');
  const worktree = useWorktree ? ((await readText(git, 'config.worktree')) ?? '') : '';
  const config = readConfigSettings(`${main}\n${worktree}`);
  const fromConfig = configReason(config);
  if (fromConfig) return refuse(fromConfig);
  const index = await readIndex(git, options.sha1 ?? sha1);
  if (index?.entries.some((entry) => entry.skipWorktree)) return refuse('skip-worktree');
  const head = await repo.readHead();
  const merge = await readMerge(git);
  return {
    status: 'ok',
    state: { repo, config, head, unborn: head.hash === null, index, merge },
  };
}

/** New branch, commit and merge need a commit to start from: an unborn branch refuses them. */
export function requireBorn(state: RepoWriteState): GitWriteRefusal | null {
  return state.unborn ? { kind: 'unsupported-write', reason: 'unborn-branch' } : null;
}
