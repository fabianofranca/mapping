# Table tool window — 2026-12-05 (épico `epic/table-window`)

## Pendências

- New tokens (TW1, `src/theme/tokens.ts`, in `Sizes`): `size-table-col-min` (64px) and `size-table-col-max` (640px), the limits of a resized grid column; `size-table-col-hit` (16px), the hit area of a column header border; `size-table-canvas-peek` (160px), the strip of canvas left above the maximized Table window. Used from TW2 and TW3.
- `DataGrid` (TW2, `src/ui/table/TableGrid.tsx`): resizable columns (the `role="separator"` handle in `ColumnResizer.tsx`), widths that start from the content (`columnFit.ts`), the `enum` cell as a select (`SimpleEditor`'s `enumControl`) and the sticky header; `TableEditor` is a thin wrapper over `TableGrid`.
- `ToolWindow` (TW3, `src/ui/ToolWindow.tsx`): the Table window as the eighth bottom tab, compact, with the Maximize/Restore action (`tableMaximized`, CSS only), which sits at the end of the path row with Follow selection: the header has room for the close button only at 900 px.
- Path and pane layout (TW3, `src/ui/table/TableNavigator.tsx`, `src/theme/tableNavigator.css`): the `nav` path with crumbs, two-level and all-in-columns panes, tabs and per-pane scroll.
- Details table summary (TW4, `src/ui/TableField.tsx`, `src/theme/details.css`): the `table` field's label row (label, required mark, help, review mark, count and **Edit table**), the row names as link buttons (up to 8, then "and N more"), the `warning` icon on a row with a pending item, the "New row" badge and removed-rows note in the review, and the `is-shown` accent border while the Table window shows the field; no cell editing.
- Review in the Table window (TW5, `src/ui/table/TableWindow.tsx`, `src/ui/review/reviewItem.tsx`): the window shows the review of the selected `table` field with the same review item as the Review panel (extracted into `reviewItem.tsx`); no new token, class or icon.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-05: version 145 (`1796474493-49b7`, before it `1796454290-15af`), in one publish with the index last (`lastChange` filled in). The four new tokens (`size-table-col-min`, `size-table-col-max`, `size-table-col-hit`, `size-table-canvas-peek`) entered the Sizes family of `tokens.json`, and the usage note of `size-grid-col-min` was corrected; the guides and previews of `DataGrid` (resizable columns, sticky header, `enum` as a select, the Table window with two-level navigation, the Details summary), `ToolWindow` (the Table tab and the maximized window), `Tabs` and `PropertyGrid` were updated, and so were `Layouts.md`, `Contraste.md` (a new "Table (window and summary)" table: every text pair at 4.5:1 or more and every mark at 3:1 or more in both themes), `Revisao.md`, `Atalhos.md` and `README.md`. The review in the Table window (TW5) only got notes: no new token, class or icon.

## Ficou sem gravar

- `bundle.css` was not edited: the classes `.column-resizer`, `.grid-head-cell`, `.table-summary*`, `.table-navigator`, `.table-pane*` and the compact-tab rules are in the previews' own `<style>`, and the old `.data-grid` rule with `--cols` stays in the bundle (the previews override it). Motivo: the `bundle.css` is generated from the app's CSS and `docs/DESIGN-SYSTEM.md` does not ask for rewriting it in this delivery; the item "Classes missing from `bundle.css`" can take them.
- The `@dsCard` heights of `DataGrid` (3300) and `ToolWindow` (3400) are estimated from a local render, and the artifact was not seen in its own viewer. Motivo: the closing session had no viewer; check whether any card is cut off.
- The cap of 60 tokens per non-color family in `format.md` was not checked in the viewer (the Sizes family already had 62 before and now has 66). Motivo: it could not be confirmed that the four new tokens show.
- The `Tabs` preview and the `ToolWindow` cards with six tabs (no History, no Table) are still stale. Motivo: they were already so before and are outside this delivery's items.
- A possible defect of the app, not fixed: `.review-panel .table-field-head > .button` (`src/theme/review.css`) hides the "Edit table" button in the review's Details; it was documented as the current behavior. Motivo: it is a defect of the app, not a DS change; it goes to the owner as `bug` #4296.
