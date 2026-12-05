# Restore a version from git as a proposal, and read a project at a commit in the MCP — [Não lançado] (épico `epic/git-restore`)

## Pendências

Phase GR3 (stage #3229), for the **Mapping** artifact, checked at 1280×720 and 900×720, light and dark:

- `HistoryBar`: gains the **Restore this version** button (a snapshot) or **Restore `<7-hex>`** (a comparison), a `Button` with the `undo` icon, next to **Back to the project**; hidden on **Uncommitted changes** and on a root commit's empty Before; disabled, with a tooltip that says why, while a restore runs and on a read-only project.
- `HistoryBar`: the restore status line (`history-bar-status`, small text, ellipsis; `role="status"` for "Restoring…" and "This version is the same as the project."; `role="alert"` in `color-danger` for each error), between the LFS note and the buttons. The History window shows the same line above the list when no History view is open.
- `CommitRow`: the row menu (⋯) gains the **Restore this version** item after **Changes in this commit** (disabled with a tooltip like the button; absent on **Uncommitted changes** and on an unreadable row).

## Sincronização

Not written yet; the epic closing fills this in.

## Ficou sem gravar

None yet.
