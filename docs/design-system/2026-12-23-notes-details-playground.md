# The note's Type and Theme, simpler fields in Details and a truer Playground — 2026-12-23 (épico `epic/notes-details-playground`)

## Pendências

- Table field in Details (`TableField`, C1): one full-width control with the text field's height and shape (count, warning icon, table icon; accent border while the window shows the field), replacing the summary with row names; in a review, one muted line of row counts under it.
- Tag field (`.tag-input`, C1): never passes the right edge of its column.
- Color dots (`.color-dots`, C1): six to a line at most, fewer in a narrow column.
- `Choice` (`src/ui/controls/Choice.tsx`): new `hideLabel`, a label only for screen readers; the yes/no cell of a custom table (`src/ui/table/TableGrid.tsx`, `src/theme/tableWindow.css`) shows only the checkbox.
- Review conflict text (`ReviewHeader`, A3): a new sentence for a change that uses a renamed type or field, in the header of the proposal, the item and the change; a merge review shows only its first part.
- Number field with `suggestions` (`src/ui/NumberSuggestions.tsx`, `src/theme/editor.css`, B2): a small arrow button inside the field at its right end opens a `SuggestionPanel` with every value; the current one is highlighted and the default carries a muted `default` / `padrão` at the right.
- Catalog Playground (`PlaygroundFields`, D2): the fields are the ones of Details (Style, tags, icon list, table with columns and sections), with in-place tables.
- Hidden-fields line (`HiddenFieldsLine`, its styles and texts): component removed; the "N hidden fields · Show" line is gone everywhere (Details, the Playground, inside tables and objects).
- Catalog Playground size range: from 2 to 4 times the component's size.
- Review marks on an object field (`ObjectField`, CL1): the section heading carries the warning background and left bar, and each changed inner field its marker.
- Mini table of a linked item (CL1): a new full-width bold section row (`.mini-section`).
- Review row (CL1): the label has a minimum width and the conflict flag truncates.
- Style summary in Details (`StyleField`, CL1): a full-width row under the Style select; a narrow label column grows to its longest word.
- Review list columns (CL3): in a narrow list the name column takes 60% (never leaving the rest under its own minimum); the page and the conflict flag (down to its icon) use only what the label leaves.
- Narrow fields (CL3): side padding `--space-0-5` in the X, Y, W, H fields and the annotation label; under 1200 px the Style row stacks, label over a full-width picker.
- Narrow option selector and review badge (CL4): side padding `--space-0-5` in the text options of a Details selector; in a review row the label gives way before the badge.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-23: version 187 (the files in version 186, the index in 187).

- Table field as one control, in the guide and preview of `DataGrid`, the `PropertyGrid` guide and preview, `Revisao.md` and `Atalhos.md`.
- Tag field and color dots inside their column (`PropertyGrid` and `ColorField` guides, `bundle.css`).
- `Choice` `hideLabel` and the yes/no cell (guide and preview).
- Renamed type or field in `ReviewHeader` (guide and preview).
- Number field with common values in `TextField` (guide and preview).
- Catalog Playground with the Details controls, in-place tables and the range up to four times the size (`CatalogPage` guide; the range in its preview).
- Hidden-fields line removed from the `PropertyGrid`, `DataGrid` and `CatalogPage` guides, the `PropertyGrid` preview, `Contraste.md` and `bundle.css`.
- Review marks on an object field (`ChangeMark` guide, `PropertyGrid` guide and preview); contrast with the existing tokens, light and dark.
- Section row of the linked item's mini table (`ArrowPanel` guide, `bundle.css`).
- Review row and list columns: label minimum, truncating conflict flag, 60% name column, badge (`ReviewRow` guide and preview, `bundle.css`).
- Style summary row, growing label column, narrow fields, stacked Style row and narrow option selector (`StyleField` and `PropertyGrid` guides, `StyleField` preview, `bundle.css`).

## Ficou sem gravar

- A drawing of the in-place table inside the Playground preview of `CatalogPage`. Motivo: the preview is a static capture of the rendered app and the new Playground was not rendered for it; the guide describes the table and the `DataGrid` preview draws its parts.
- A drawn state of the tag field at its column's edge. Motivo: the DS has no `TagSetField` guide or preview, and creating a component is the owner's decision; the rule is in `PropertyGrid` and in `bundle.css`.
