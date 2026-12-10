# Local git from the app — [Não lançado] (épico `epic/git-write`)

## Pendências

- **`HistoryBranchBar`** (new, `src/ui/history/HistoryBranchBar.tsx`): the strip at the top of the connected History window: the branch (or "Detached at `<a7>`"), the short hash, **Refresh** (moved from the window header; same `data-history-refresh`), **New branch…** and **Merge branch…**. `data-history-branch` and `data-history-head` on the strip.
- **`NewBranchDialog`** (new, `src/ui/history/NewBranchDialog.tsx`): Name with inline errors, From (current commit or **Another commit…**), the switch checkbox, the write-permission note.
- **Icons** `branch`, `merge`, `commit` (`src/ui/icons.tsx`).
- **Refresh** moves from the History window header into the strip (`HistoryRefreshButton`).
