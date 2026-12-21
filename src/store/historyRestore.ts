import type { GitRepo } from '../storage/git/repo';
import { createLfsTracker } from '../storage/git/lfs';
import { gitTreeFiles } from '../storage/git/snapshotStorage';
import { readHistoryProject, type HistorySource } from './historySession';
import type { RestoreVersionResult } from './proposalActions';
import type { ProjectSession } from './session';

// "Restore this version" over git (stage #3229, GR1, decision 7): the glue between the History
// view's sources, the repository reader of `src/storage/git/` and the open project's
// `ProposalActions.restoreVersion`. It reads the commit's project (every schema migration) and
// hands over the commit's project folder as files; the images, the Git LFS check and the packages
// are read from it when the restore needs them. Nothing is written to the repository.

/** The id prefix of a restore proposal (`restore-<7-hex>`): one place for every reader (stage #5290, decision 19). */
export const RESTORE_PROPOSAL_PREFIX = 'restore-';

/** A side of the History view that can be restored: the source and what the proposal says of its commit. */
export interface RestoreSource extends HistorySource {
  /** The full hash (40 hex digits) of the commit. */
  readonly hash: string;
  /** The first line of the commit message. */
  readonly subject: string;
}

export type RestoreHistoryResult =
  | RestoreVersionResult
  /** The commit's project could not be read (`reason` is the `loadProject` error code). */
  | { readonly ok: false; readonly error: 'unreadable'; readonly reason: string };

/**
 * Creates the restore proposal of `source` in the open project (`session`, not the History view's
 * read-only one): `restore-<7-hex>` in `proposals/`, with the images and packages it needs. The
 * caller opens the review on `proposalId`; `author` is the identity name of this device or `null`.
 */
export async function restoreHistoryVersion(
  session: ProjectSession,
  repo: GitRepo,
  source: RestoreSource,
  author: string | null,
): Promise<RestoreHistoryResult> {
  const read = await readHistoryProject(repo, source);
  if (!read.ok) return { ok: false, error: 'unreadable', reason: read.reason };
  const lfs = createLfsTracker((path) => repo.readGitFile(path));
  return session.proposalActions.restoreVersion({
    project: read.project,
    files: source.files ?? gitTreeFiles(repo, source.tree, lfs),
    commit: {
      hash: source.hash,
      subject: source.subject,
      author: source.author,
      date: source.at,
    },
    author,
  });
}
