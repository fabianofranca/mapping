# Table tool window — 2026-12-05 (épico `epic/table-window`)

## Pendências

- New tokens (TW1, `src/theme/tokens.ts`, in `Sizes`): `size-table-col-min` (64px) and `size-table-col-max` (640px), the limits of a resized grid column; `size-table-col-hit` (16px), the hit area of a column header border; `size-table-canvas-peek` (160px), the strip of canvas left above the maximized Table window. Used from TW2 and TW3.
- `DataGrid` (TW2, `src/ui/table/TableGrid.tsx`): resizable columns (the `role="separator"` handle in `ColumnResizer.tsx`), widths that start from the content (`columnFit.ts`), the `enum` cell as a select (`SimpleEditor`'s `enumControl`) and the sticky header; `TableEditor` is a thin wrapper over `TableGrid`.
- `ToolWindow` (TW3, `src/ui/ToolWindow.tsx`): the Table window as the eighth bottom tab, compact, with the Maximize/Restore action (`tableMaximized`, CSS only), which sits at the end of the path row with Follow selection: the header has room for the close button only at 900 px.
- Path and pane layout (TW3, `src/ui/table/TableNavigator.tsx`, `src/theme/tableNavigator.css`): the `nav` path with crumbs, two-level and all-in-columns panes, tabs and per-pane scroll.
- Details table summary (TW4, `src/ui/TableField.tsx`, `src/theme/details.css`): the `table` field's label row (label, required mark, help, review mark, count and **Edit table**), the row names as link buttons (up to 8, then "and N more"), the `warning` icon on a row with a pending item, the "New row" badge and removed-rows note in the review, and the `is-shown` accent border while the Table window shows the field; no cell editing.
- Review in the Table window (TW5, `src/ui/table/TableWindow.tsx`, `src/ui/review/reviewItem.tsx`): the window shows the review of the selected `table` field with the same review item as the Review panel (extracted into `reviewItem.tsx`); no new token, class or icon.
