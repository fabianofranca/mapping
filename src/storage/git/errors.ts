/** Why a repository cannot be read (decision 1 of stage #3219): each gives a typed result, not a throw. */
export type GitUnsupportedReason = 'worktree' | 'alternates' | 'sha256' | 'index-v1';

/** Bytes that are not what the git format says (a corrupt or truncated object, index or pack). */
export class GitFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GitFormatError';
  }
}

/** A repository kind the reader does not read; `openGitRepo` turns it into `{ status: 'unsupported' }`. */
export class GitUnsupportedError extends Error {
  constructor(readonly reason: GitUnsupportedReason) {
    super(`Unsupported git repository: ${reason}`);
    this.name = 'GitUnsupportedError';
  }
}
