# Visual project history from git — 2026-12-03 (épico `epic/git-history`)

## Pendências

- **History window** (`src/ui/history/HistoryWindow.tsx`, `CommitRow.tsx`, `ConnectRepository.tsx`; bottom tab with the new `history` icon, no shortcut number, only for a folder project): rows are `Button`s with `aria-pressed` (subject, then author · date · short hash, then the summary), a row ⋯ `ActionMenu` with "Changes in this commit", Uncommitted changes as the first row, "Load more", and a muted note for the shallow clone. Tokens: `--color-selection` for a pressed row, `--color-hover`, `--color-border`, `--space-*`, `--t-text-small`.
- **Connect and permission notices** (`ConnectRepository.tsx`): a text and one `Button`: **Connect repository…**, **Allow reading the repository** (primary), plus the notices for no repository, a folder that does not contain the project folder, and the unsupported layouts (worktree, alternates, SHA-256, v1 index).
- **History bar** (`src/ui/history/HistoryBar.tsx`, in `panels.css`): the same 40px strip as the review bar (`--size-stripe`, `--color-selection`, accent bottom border) with the `history` icon, "Viewing <hash> · <subject>" or "Comparing <a> → <b>", the Git LFS notice and **Back to the project**. In the History view it replaces the review bar; the main bar's **Edit** stays disabled with "A past version is read-only.".
- **Review without decision controls** (`src/ui/review/*`, when `review.decidable` is false): no ✓ ✕, notes, decision card, Replacement card actions, decision filters or progress; rows and cards show "N changes"; the review bar and the quick review bar offer nothing to decide.

## Sincronização

Versão 1796239685-e2f7, unchanged: the **Mapping** artifact was not written at this closing. The single publish (guides and previews for HistoryWindow, ConnectRepository and HistoryBar, the review guide tweaks, the ToolWindow note, `Revisao.md`, the `history` icon and the index with `lastChange`) was refused by the artifact with "You haven't viewed the latest version of this artifact", even after re-reading the index and the edited files (version unchanged) and listing the files; `force` was not used. Only the standalone upload of the icon asset `history.svg` (id `41b1b322445f20c423a99568e57f1241`) reached the artifact, unreferenced by the index.

## Ficou sem gravar

- **History window** (`HistoryWindow`, `CommitRow`, tab with the `history` icon): the same refusal; guide and preview were prepared and checked against the code, not written.
- **Connect and permission notices** (`ConnectRepository`): the same refusal; guide and preview prepared, not written.
- **History bar** (`HistoryBar`): the same refusal; guide and preview prepared, not written.
- **Review without decision controls** (`ReviewBar`, `DecisionControl`, `ReviewRow`, `ProposalRow`, `ReviewHeader`, `ReplacementCard`, `Revisao.md`): the same refusal; guide tweaks prepared, not written.
- **Icon `history`**: the asset was uploaded, but its entry in the index (`assetGroups.Icons`) depends on the refused publish; until then it is outside the DS icon count.
