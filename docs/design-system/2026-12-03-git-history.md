# Visual project history from git — 2026-12-03 (épico `epic/git-history`)

## Pendências

- **History window** (`src/ui/history/HistoryWindow.tsx`, `CommitRow.tsx`, `ConnectRepository.tsx`; bottom tab with the new `history` icon, no shortcut number, only for a folder project): rows are `Button`s with `aria-pressed` (subject, then author · date · short hash, then the summary), a row ⋯ `ActionMenu` with "Changes in this commit", Uncommitted changes as the first row, "Load more", and a muted note for the shallow clone. Tokens: `--color-selection` for a pressed row, `--color-hover`, `--color-border`, `--space-*`, `--t-text-small`.
- **Connect and permission notices** (`ConnectRepository.tsx`): a text and one `Button`: **Connect repository…**, **Allow reading the repository** (primary), plus the notices for no repository, a folder that does not contain the project folder, and the unsupported layouts (worktree, alternates, SHA-256, v1 index).
- **History bar** (`src/ui/history/HistoryBar.tsx`, in `panels.css`): the same 40px strip as the review bar (`--size-stripe`, `--color-selection`, accent bottom border) with the `history` icon, "Viewing <hash> · <subject>" or "Comparing <a> → <b>", the Git LFS notice and **Back to the project**. In the History view it replaces the review bar; the main bar's **Edit** stays disabled with "A past version is read-only.".
- **Review without decision controls** (`src/ui/review/*`, when `review.decidable` is false): no ✓ ✕, notes, decision card, Replacement card actions, decision filters or progress; rows and cards show "N changes"; the review bar and the quick review bar offer nothing to decide.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-03: version 135 (the first publish was refused with "latest version not viewed"; after reading the artifact page itself it went through on the retry, without `force`). New guides with a preview: `HistoryWindow`, `ConnectRepository` and `HistoryBar`. Updated guides: `ReviewBar`, `DecisionControl`, `ReviewRow`, `ProposalRow`, `ReviewHeader` and `ReplacementCard` (review without decision controls, `review.decidable` false), `ToolWindow` (the History tab) and `Revisao.md` (a new row in the table). The `history.svg` icon entered the Icons group (`assetGroups.Icons.files` and `order`) and the index `lastChange` was filled in (`Claude Code (epic git-history)`).

## Ficou sem gravar

None
