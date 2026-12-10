import type { GitWriteRefusal } from '../storage/git/errors';

// The merge plan (stage #4763, GW4, decisions 19 to 22 and 24): what merging a branch into the
// current one would do, computed from the repository and nothing written. This file first holds the
// CONTRACT the dialogs read; the plan itself is filled in by the same phase.

/** A branch the merge can take: a local one, or a remote-tracking one under its `<remote>/…` name. */
export interface MergeCandidate {
  /** The short name: `feature/x`, or `main` under a remote. */
  readonly name: string;
  /** The full ref: `refs/heads/feature/x`, `refs/remotes/origin/main`. */
  readonly ref: string;
  /** The tip commit. */
  readonly hash: string;
  /** `null` for a local branch. */
  readonly remote: string | null;
}

/** What a row of the branch list shows about its tip (decision 19); read one row at a time. */
export interface MergeRowInfo {
  /** Commits ahead of `HEAD` (`git rev-list --count HEAD..<tip>`), at most `AHEAD_CAP`. */
  readonly ahead: number;
  /** The count stopped at the cap: the row says "1000+". */
  readonly capped: boolean;
  /** The tip is an ancestor of `HEAD` (or equal): a disabled row. */
  readonly merged: boolean;
  /** The project folder's tree differs between the merge base and the tip. */
  readonly touchesProject: boolean;
  readonly author: string;
  /** ISO 8601, the tip's author date. */
  readonly at: string;
  /** The tip's subject line. */
  readonly subject: string;
}

export const AHEAD_CAP = 1000;

/** Why the merge cannot even be planned: each has its reason and fix in the dialog (decision 24). */
export type MergeRefusal =
  /** Decision 7's states (a lock, a rebase, a bare repository, …) and the writer's refusals. */
  | { readonly kind: 'repo'; readonly refusal: GitWriteRefusal }
  | { readonly kind: 'detached-head' }
  /** A merge is already in progress (`MERGE_HEAD`). */
  | { readonly kind: 'merge-in-progress' }
  /** Uncommitted or staged changes on a path the merge writes. `project`: some are in the project folder. */
  | {
      readonly kind: 'dirty';
      readonly paths: readonly string[];
      readonly project: boolean;
    }
  /** An untracked file where the merge would write. */
  | { readonly kind: 'untracked'; readonly paths: readonly string[] };

export type TreeConflictKind =
  'content' | 'add-add' | 'modify-delete' | 'file-folder' | 'mode';

/** Why the merge goes to the terminal (decisions 19, 22 and owner decision 5 / P3). */
export type TerminalReason =
  /** Unrelated histories. */
  | { readonly kind: 'no-base' }
  /** More than one best common ancestor (git would build a virtual base). */
  | { readonly kind: 'criss-cross' }
  /** The walk reached `.git/shallow` (or a missing object) before the base. */
  | { readonly kind: 'shallow' }
  /** A path both sides changed that the app does not resolve. `inside`: in the project folder. */
  | {
      readonly kind: 'conflict';
      readonly path: string;
      readonly inside: boolean;
      readonly conflict: TreeConflictKind;
    }
  /** The project's `mapping.json` of the three sides are different projects. */
  | { readonly kind: 'different-projects' }
  /** A side's project cannot be read (not valid, a newer schema, a missing library). */
  | { readonly kind: 'unreadable-project'; readonly side: 'base' | 'ours' | 'theirs' };

/** The steps of the terminal dialog (decision 23) need these. */
export interface MergeTerminalPlan {
  readonly status: 'terminal';
  readonly candidate: MergeCandidate;
  readonly reasons: readonly TerminalReason[];
  /** The project folder as a path from the repository root (`.` at the root). */
  readonly projectFolder: string;
  /** `merge.mapping.driver` in `.git/config` and `merge=mapping` on the project's `mapping.json`. */
  readonly driverSet: boolean;
}

/** The merge the app can prepare (GW5 writes it): the preview of decision 24. */
export interface MergeReadyPlan {
  readonly status: 'ready';
  readonly candidate: MergeCandidate;
  readonly base: { readonly hash: string; readonly subject: string };
  /** "N changes come in directly": the project changes the merge applies without a conflict. */
  readonly direct: number;
  /** "N conflicts in the project": the changes of the merge proposal. */
  readonly conflicts: number;
  /** "N files outside the project come in the commit". */
  readonly outside: number;
  /** "N items stay as ours". */
  readonly kept: number;
  /** The tip descends from `HEAD`: the terminal would fast-forward, the app makes a merge commit (P4). */
  readonly fastForward: boolean;
}

export interface MergeRefusedPlan {
  readonly status: 'refused';
  readonly candidate: MergeCandidate;
  readonly refusal: MergeRefusal;
}

/** An unexpected failure while planning: the dialog says so and offers to try again. */
export interface MergeFailedPlan {
  readonly status: 'error';
  readonly candidate: MergeCandidate;
}

export type MergePlan =
  MergeReadyPlan | MergeTerminalPlan | MergeRefusedPlan | MergeFailedPlan;
