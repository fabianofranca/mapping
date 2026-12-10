# Local git from the app — [Não lançado] (épico `epic/git-write`)

## Pendências

- **`HistoryBranchBar`** (new, `src/ui/history/HistoryBranchBar.tsx`): the strip at the top of the connected History window: the branch (or "Detached at `<a7>`"), the short hash, **Refresh** (moved from the window header; same `data-history-refresh`), **New branch…** and **Merge branch…**. `data-history-branch` and `data-history-head` on the strip.
- **`NewBranchDialog`** (new, `src/ui/history/NewBranchDialog.tsx`): Name with inline errors, From (current commit or **Another commit…**), the switch checkbox, the write-permission note.
- **Icons** `branch`, `merge`, `commit` (`src/ui/icons.tsx`).
- **Refresh** moved from the History window header into the strip (`HistoryBranchBar`).
- **`CommitDialog`** (new, `src/ui/history/CommitDialog.tsx`): Message (`TextArea`), Author (name and email `TextField`s with the source line, `data-commit-author-source`), Files (the project's files with added, modified or deleted; the ones staged outside collapsed under a ghost `Button`, `data-commit-outside`), the note, the `commit.gpgsign` warning (`data-commit-gpgsign`), the refusal of the plan (`data-commit-refusal`) and the failure of the commit (`data-commit-failure`). It stays open on a failure and toasts "Committed `<a7>`" on success. `data-commit-dialog` on the form and `data-commit-file` on each file row.
- **Commit…** button (`Button`, `size="sm"`, `data-commit-open`, class `history-row-commit`) at the end of the Uncommitted changes row, shown only where the app can write.
- **"N files"** summary on the Uncommitted changes row when only files changed (`filesSummary`).
- CSS in `src/theme/panels.css` for `.history-row-commit`, `.commit-files`, `.commit-file*`, `.commit-outside` and `.commit-author`, tokens only.
- **`MergeBranchDialog`** (new, `src/ui/history/MergeBranchDialog.tsx`, `size="md"`): the steps strip (`ol`, `aria-current="step"`), a `TextField` filter, a `group` of rows (`role="button"`, `aria-pressed` for the picked one) grouped by `group` (Local, then Remote · `<remote>`; empty sections omitted), the preview panel and the footer (discard note, `Button` Cancel, primary `Button` Prepare merge, inside a `Tooltip` when the plan is ready). Row info loads one row at a time. `data-merge-branch` (display name), `data-merge-ahead`, `data-merge-capped` and `data-merge-merged` on each row; `data-merge-preview` with `data-merge-status` (`ready|terminal|refused|error`), `data-merge-direct`, `data-merge-conflicts` and `data-merge-outside` on the preview; `data-merge-prepare` on Prepare merge.
- **`MergeInTerminalDialog`** (new, `src/ui/history/MergeInTerminalDialog.tsx`, `size="md"`): the reasons list and four steps with `pre` command blocks, each with a `Button` Copy (`data-merge-copy`, label becomes "Copied"); `data-merge-terminal` on the root; Close `Button` only.
- **Merge branch…** button enabled wherever **New branch…** is (`data-history-merge`); it opens `MergeBranchDialog`.
- **Icon** `commit` is now used on the **Commit…** button of the Uncommitted changes row.
- CSS in `src/theme/panels.css` for `.merge-*`, tokens only.
- **`MergeInProgressNotice`** (new): the notice shown while a merge is in progress, with **Apply and commit…**, **Not now** and **Discard merge**.
- **Merge in progress badge** on the strip (`HistoryBranchBar`, `src/ui/history/HistoryBranchBar.tsx`): shown from `MERGE_HEAD`.
- **Apply and commit…** in `ReviewHeader` (`src/ui/review/ReviewHeader.tsx`) for the merge proposal: commits the merge once the proposal is no longer open.
- **Commit dialog's merge variant** (`CommitDialog`, `src/ui/history/CommitDialog.tsx`): the message prefilled with the merge's `MERGE_MSG` and the two parents.
- **Status bar item** for the merge in progress (new; the status bar is outside this list's files).
- GW6 adds no component or token: the visual pass of R107 checks the strip, the New branch and Merge branch dialogs, the terminal dialog, the review with **Apply and commit…**, the commit dialog, the notice and the status bar item at 1280×720 and 900×720 in both themes. These records are complete.
- GWF (fix phase) changes no component or token: the Local list of `MergeBranchDialog` no longer shows the current branch; the Uncommitted changes row's button (`CommitRow`) is disabled when only files outside the project changed (the existing disabled look); `CommitDialog` shows the existing `path` sentence for the new refusal reason `line-endings`; four sentences of `history.merge.refused.inProgress` and `history.mergeNotice.fail.notOwn` now name `git status` before `git merge --abort`.
