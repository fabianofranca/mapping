# Page find and reorder — 2026-12-06 (épico `epic/page-find-reorder`)

## Pendências

- PN1: the Page menu gains a pinned "Filter pages" search field (`TextField`, `type="search"`) above the list, the `data-first-match` row look (hover background while the field has focus) and the muted `page-empty` line for no match; `PickerList` gains the optional `head` slot.
- PN2: Manage pages gains the grip (`.grid-grip`, loose button) at the start of the Name cell, the dimmed dragged row and the accent drop line on the target row's cells (`src/theme/dialogs.css`).

## Sincronização

Gravado no artefato **Mapping** on 2026-12-06: version 149. PN1 went to `project/components/PageMenu/README.md` (pinned "Filter pages" field, `data-first-match` row, `page-empty` line, `head` slot of `PickerList`, filtered and no-match states, keyboard behavior) and PN2 to `project/components/PageDialogs/README.md` (the `.grid-grip`, dimmed dragged row, accent drop line, one undo entry per drop, keyboard reorder); `project/design-system.json` only got `lastChange`.

## Ficou sem gravar

- No `preview.html` for PageMenu or PageDialogs. Motivo: neither component has a preview file in the artifact, so there was nothing to update.
- `bundle.css` rules for `.page-*` and `.grid-grip`. Motivo: the artifact's `bundle.css` has no `.page-*` or `.grid-grip` rules to sync, and only existing tokens were used.
