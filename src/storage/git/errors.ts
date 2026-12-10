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

/** Why a write refuses (decisions 3, 4, 6, 7 and 8 of stage #4763): each gives a typed result, not a throw. */
export type GitWriteReason =
  // Repository state (decision 7).
  | 'index-lock'
  | 'rebase'
  | 'cherry-pick'
  | 'revert'
  | 'bisect'
  | 'sequencer'
  | 'bare'
  | 'reftable'
  | 'sparse-checkout'
  | 'skip-worktree'
  | 'unborn-branch'
  // The reader refuses the repository (decision 1 of stage #3219).
  | 'worktree'
  | 'alternates'
  | 'sha256'
  | 'index-v1'
  // The index (decision 4).
  | 'split-index'
  | 'sparse-index'
  | 'unknown-extension'
  // Attributes (decision 6).
  | 'filter'
  | 'working-tree-encoding'
  // The working tree (decision 8).
  | 'symlink'
  | 'submodule'
  | 'executable'
  | 'too-large';

export type GitWriteRefusal =
  /** `<file>.lock` exists (decision 3); `file` is its path under `.git`, as `index.lock`. */
  | { readonly kind: 'locked'; readonly file: string }
  /** The ref no longer holds the value the app read. */
  | { readonly kind: 'ref-moved'; readonly ref: string }
  /** The index no longer has the checksum the app read. */
  | { readonly kind: 'index-changed' }
  | {
      readonly kind: 'unsupported-write';
      readonly reason: GitWriteReason;
      /** The path that caused it, when one did (`filter`, `symlink`, `too-large`, ...). */
      readonly path?: string;
    };

/** A write step that refuses with a typed reason instead of throwing. */
export type GitWriteResult<T = void> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly refusal: GitWriteRefusal };
