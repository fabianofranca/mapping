import { signal } from '@preact/signals';

// Banners the user can dismiss. It is session-only UI state (the open app):
// it does not go to `localStorage`, to `mapping.json` or to undo (B9, P8).

/** The preview build's banner was dismissed in this session (the PREVIEW badge stays). */
export const previewBannerDismissed = signal(false);

export function dismissPreviewBanner(): void {
  previewBannerDismissed.value = true;
}

/** Opening notice keys that may stay at the top after the home screen leaves. */
export type ProjectNoticeKey = 'home.folderHasProject';

/** Notice of the last project opening (session UI state; the key, to follow the language). */
export const projectNotice = signal<ProjectNoticeKey | null>(null);

export function dismissProjectNotice(): void {
  projectNotice.value = null;
}

/** What a project switch changed in the project, by kind (the History rows' words: "2 created, 1 changed"). */
export interface SwitchSummary {
  readonly created: number;
  readonly removed: number;
  readonly moved: number;
  readonly changed: number;
  readonly replaced: number;
}

/**
 * The notice of a branch switch or delete (stage #5063, decision 24), shown at the top of the editor
 * or of the start screen until dismissed, the next switch or the project closes. Session UI state
 * like `projectNotice`: a toast would not survive the reopen.
 */
export type BranchNotice =
  /** Switched to `branch`; `previous` is the branch `HEAD` was on (`null`: detached), for "Back to …". */
  | {
      readonly kind: 'switched';
      readonly branch: string;
      readonly previous: string | null;
      readonly summary: SwitchSummary;
    }
  /** Switched to `branch`, which has no `project`: the project closed. */
  | {
      readonly kind: 'project-missing';
      readonly branch: string;
      readonly project: string;
    }
  /** Deleted `branch` (it was at `tip`); `section` is the removed `[branch]` config text, for Undo. */
  | {
      readonly kind: 'deleted';
      readonly branch: string;
      readonly tip: string;
      readonly section: string | null;
    };

export const branchNotice = signal<BranchNotice | null>(null);

export function dismissBranchNotice(): void {
  branchNotice.value = null;
}
