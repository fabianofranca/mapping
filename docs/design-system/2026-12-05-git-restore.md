# Restore a version from git as a proposal, and read a project at a commit in the MCP — 2026-12-05 (épico `epic/git-restore`)

## Pendências

Phase GR3 (stage #3229), for the **Mapping** artifact, checked at 1280×720 and 900×720, light and dark:

- `HistoryBar`: gains the **Restore this version** button (a snapshot) or **Restore `<7-hex>`** (a comparison), a `Button` with the `undo` icon, next to **Back to the project**; hidden when the side to restore has no tree (a root commit's empty Before); on **Uncommitted changes** against HEAD it reads **Restore `<HEAD hash>`**; disabled, with a tooltip that says why, while a restore runs and on a read-only project.
- `HistoryBar`: the restore status line (`history-bar-status`, small text, ellipsis; `role="status"` for "Restoring…" and "This version is the same as the project."; `role="alert"` in `color-danger` for each error), between the LFS note and the buttons. The History window shows the same line above the list when no History view is open.
- `CommitRow`: the row menu (⋯) gains the **Restore this version** item after **Changes in this commit** (disabled with a tooltip like the button; absent on **Uncommitted changes** and on an unreadable row).

## Sincronização

Gravado no artefato **Mapping** on 2026-12-05: versions 143 (guides and previews) and 144 (the index only, with `lastChange`). The three pending items above were written: `HistoryBar` (the **Restore this version** / **Restore `<7-hex>`** button with the `undo` icon, its disabled states, and the `history-bar-status` line with `role="status"` and `role="alert"`) and `HistoryWindow`/`CommitRow` (the row menu item and the status line above the list). The `HistoryWindow` preview also had the muted color moved to `.history-note.muted`, as in the code. No token, icon or DS file was created or deleted. Contrast computed from `tokens.json`: `color-danger` on `color-selection` 4.55:1 (light) and 5.54:1 (dark).

## Ficou sem gravar

- The new previews were checked by structure and by the contrast arithmetic, not rendered in the viewer.
- The artifact's `bundle.css` still has no `history-*` classes (already so before this epic); the previews declare them themselves.
