# Nested tables: a `table` column inside a `table` field, and `repeat` inside `repeat` — 2026-12-08 (épico `epic/nested-tables`)

## Pendências

- `DataGrid`: the sub-table cell ("N rows ›") is active at every level of the Table window, not only below the first table (decision 25 of #4119); the DS page still draws it at one level.
- The Table window's path and panes: the path now names a nested row and its sub-table at every level (`Variations › Color › Options`), and each pane below the first is a bound grid with the same toolbar, row menu, drag handle and pending cells as level 1; the DS page documents two levels only.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-08: version 157 (`1796754439-f781`, before it `1796710318-5818`; content and index went in the same single call, the index last in the file list). Written: `DataGrid` guide and preview, the only component touched. In the guide, the sub-table cell ("N rows ›", `subTables`) is described as active at every level of the Table window, not only below the first table; the path line says the path names the row and the sub-table of every level at any depth (for example `Variations › Color › Options`); and the **Pane** item no longer says only the first level is editable: every pane is a bound grid (`BoundTable`, the `pane` bar with the count and "+ Linha", editable cells, drag handle, row menu, resizable columns and pending cells in `color-danger-bg` with a `color-danger` border), read-only only when the window is locked or in a review and below a table that follows its type style, while `ReadOnlyLevel` stays for a level whose path no longer names a table column. In the preview, the child pane of the "Two levels" example and the second and third panes of the "All in columns" one were redrawn as bound grids (toolbar, grip, row menu, resizers, a pending required cell, and the "N rows ›" cell on the second-level table), with the captions and the path updated to name the row and the sub-table of each of the three levels. The index `lastChange` was set. No DS file was deleted, no token and no CSS rule was added (the preview only reuses the existing grid, `Button` link and `input-invalid` rules). Both `## Pendências` items are covered.

## Ficou sem gravar

None. The preview was rendered in headless Chrome with the tokens of `tokens.json` and `bundle.css`, in the light and dark themes, to check layout and wrapping; it uses only pairs already in the guide (`color-text` and the `Button` link on `color-surface`, and the `color-danger-bg` pending cell with its `color-danger` border), so no new contrast pair needed a computation. The artifact page itself was not opened.
