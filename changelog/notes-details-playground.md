# The note's Type and Theme, simpler fields in Details and a truer Playground — [Não lançado] (épico `epic/notes-details-playground`, PR #5837, MCP 0.140.0, schema v35)

## Adicionado

- Number fields accept `suggestions` in the specialization format (`formatVersion` 48): a `number` field, a `number` column of a table at any level and a `number` inner field of an object take a list of common numbers, which never restricts the value. It is checked by `validate_library` and `validate_specialization`.
- A number field with `suggestions` has an arrow at its right end that opens the list of common values (also ↓, Alt+↓ and Ctrl+Space), marking the current value and the default; any other number can still be typed. The Text's Size of the notes library offers 10 to 64 and defaults to 14.
- The Catalog Playground edits a type with the controls of Details: Style, tags, the icon list, tables with `+ Column` and `+ Section`, and ready examples for what the project does not have, also from the home screen.
- The notes library's note has a Type (sticky, card, compact card) and, for cards, a Theme (light, dark, system); `system` follows the drawing mode, so the drawing mode selector shows in every project that uses Notes. Existing notes keep their look (the library goes to version 14 with a migration).

## Alterado

- In Details, a table field is now one control like the other fields: it shows the row count and opens the Table window. In a proposal review, the line under it says how many rows are new, leave or change.
- The Catalog Playground's maximum size is 4 times the component's size (was 2).
- Fields tied by circular conditions, which would all be hidden, now all show; `validate_specialization` and `validate_library` warn with `condition-cycle`.
- MCP 0.140.0 (minor): the server accepts specialization `formatVersion` 48, `get_proposal` adds `renamed` to the conflict of a renamed type or field, and there is the new warning code `condition-cycle`. No tool was added or removed; schema v35.

## Removido

- The "N hidden fields · Show" line is removed everywhere (Details, the Playground, inside tables and objects); hidden values stay stored.

## Corrigido

- A pending proposal that uses a type id or a field name that an update of the specialization renamed now shows the change in conflict and says the new name, instead of applying the old one without a word.
- The "no images yet" message no longer covers a canvas that has notes, markings or arrows; it shows only on an empty one.
- A yes/no column of a custom table shows only its checkbox, so it is as narrow as its header; screen readers still hear the column and row.
- The tag field no longer passes the right edge of the Details panel.
- The compact card always shows its tag dots, centered with the title.
- In a narrow window, the `compact card` option of **Type** is shown whole, and the badge of a deep review row is no longer cut.
- In a review, a changed object field keeps the layout of Details and is marked, with its changed inner fields, and the review list shows the values that changed instead of cut JSON.
- **Linked by arrow** and the List show a note's own table columns and section titles.
- The Tags list closes when the focus leaves the field.
- A review row keeps its label visible beside the badges and the conflict flag.
- The creation card in a review no longer mentions fields marked "+".
- A table column with no saved width fits its header and cells.
- The style preview in **Configure** shows the style's chip.
- In a narrow window, the Style summary in Details uses the full width, and a field label no longer breaks in the middle of a word.
- A note's table shows its section titles in upper case.
- History keeps what a restore answered ("This version is the same as the project.") when the repository reconnects and opens the same selection again.
- In a narrow review list, a row's label is no longer cut down to its first letters: the name column keeps more room, and the page and the conflict flag give way first.
- With a wider system font, X, Y, W and H and the annotation label placeholder are no longer cut; in a compact window, the Style picker takes the panel's width.
