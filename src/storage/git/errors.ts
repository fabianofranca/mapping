/** Why a repository cannot be read (decision 1 of stage #3219): each gives a typed result, not a throw. */
export type GitUnsupportedReason = 'worktree' | 'alternates' | 'sha256' | 'index-v1';

/** Bytes that are not what the git format says (a corrupt or truncated object, index or pack). */
export class GitFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GitFormatError';
  }
}

/**
 * An index entry whose path is not valid UTF-8. The app keeps paths as strings, so it cannot keep
 * such an entry byte-for-byte: every write that has to read the index refuses (`non-utf8-path`).
 */
export class GitIndexPathError extends GitFormatError {
  constructor() {
    super('Index path is not valid UTF-8');
    this.name = 'GitIndexPathError';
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
  // A conversion the staging cannot reproduce exactly (`core.safecrlf=true`, `ident`).
  | 'line-endings'
  // The working tree (decision 8).
  | 'symlink'
  | 'submodule'
  | 'executable'
  | 'too-large'
  // The index holds a path that is not UTF-8 (decision 4, the byte fallback is not kept).
  | 'non-utf8-path'
  // A commit (decision 16).
  | 'detached-head'
  | 'unmerged'
  | 'merge-in-progress'
  // The merge commit (decision 29): `MERGE_MSG`'s merge proposal is still open.
  | 'merge-proposal-open'
  // Commits but no `.git/index`: an empty index would commit the deletion of every other file.
  | 'missing-index'
  | 'nothing-to-commit'
  // A merge (decisions 25 and 31): a path that is not a plain relative one (`..`, `.git`, empty),
  // Discard with no merge in progress, and the folder holds no repository.
  | 'unsafe-path'
  | 'no-merge'
  | 'no-repository'
  // A branch switch (decisions 4 and 10 to 13 of stage #5063): a path that is a file on one side
  // and a folder on the other, an untracked file or folder where the target writes, a branch
  // checked out in a linked worktree, and the branch that is already current.
  | 'file-folder'
  | 'in-the-way'
  | 'checked-out-elsewhere'
  | 'current-branch'
  // The operation needs a write to `.git/config`, which the browser refuses (decision 22 of #4514):
  // a switch to a branch that exists only on a remote, the delete of a branch with a section.
  | 'config-write'
  // `.git/config` is not valid UTF-8: editing it as text would not keep its other bytes (BR2, BR5).
  | 'non-utf8-config';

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
