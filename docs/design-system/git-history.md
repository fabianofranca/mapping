# Visual project history from git — [Não lançado] (épico `epic/git-history`)

## Pendências

- **History window** (`src/ui/history/HistoryWindow.tsx`, `CommitRow.tsx`, `ConnectRepository.tsx`; bottom tab with the new `history` icon, no shortcut number, only for a folder project): rows are `Button`s with `aria-pressed` (subject, then author · date · short hash, then the summary), a row ⋯ `ActionMenu` with "Changes in this commit", Uncommitted changes as the first row, "Load more", and a muted note for the shallow clone. Tokens: `--color-selection` for a pressed row, `--color-hover`, `--color-border`, `--space-*`, `--t-text-small`.
- **Connect and permission notices** (`ConnectRepository.tsx`): a text and one `Button`: **Connect repository…**, **Allow reading the repository** (primary), plus the notices for no repository, a folder that does not contain the project folder, and the unsupported layouts (worktree, alternates, SHA-256, v1 index).
- **History bar** (`src/ui/history/HistoryBar.tsx`, in `panels.css`): the same 40px strip as the review bar (`--size-stripe`, `--color-selection`, accent bottom border) with the `history` icon, "Viewing <hash> · <subject>" or "Comparing <a> → <b>", the Git LFS notice and **Back to the project**. In the History view it replaces the review bar; the main bar's **Edit** stays disabled with "A past version is read-only.".
- **Review without decision controls** (`src/ui/review/*`, when `review.decidable` is false): no ✓ ✕, notes, decision card, Replacement card actions, decision filters or progress; rows and cards show "N changes"; the review bar and the quick review bar offer nothing to decide.

## Sincronização

Not written yet: filled in at the epic closing.

## Ficou sem gravar

None yet.
