# The note's Type and Theme, simpler fields in Details and a truer Playground — [Não lançado] (épico `epic/notes-details-playground`)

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
- Narrow option selector and review badge (CL4): side padding `--space-0-5` in the text options of a Details selector; the review row's badge never shrinks, the label gives way.
