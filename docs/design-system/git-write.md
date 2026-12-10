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
