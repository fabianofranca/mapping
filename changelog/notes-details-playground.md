# The note's Type and Theme, simpler fields in Details and a truer Playground — [Não lançado] (épico `epic/notes-details-playground`, PR #5837, MCP 0.140.0, schema v35)

## Adicionado

- Number fields accept `suggestions` in the specialization format (`formatVersion` 48): a `number` field, a `number` column of a table at any level and a `number` inner field of an object take a list of common numbers, which never restricts the value. It is checked by `validate_library` and `validate_specialization`.

## Alterado

- In Details, a table field is now one control like the other fields: it shows the row count and opens the Table window. In a proposal review, the line under it says how many rows are new, leave or change.

## Corrigido

- A pending proposal that uses a type id or a field name that an update of the specialization renamed now shows the change in conflict and says the new name, instead of applying the old one without a word.
- The "no images yet" message no longer covers a canvas that has notes, markings or arrows; it shows only on an empty one.
- A yes/no column of a custom table shows only its checkbox, so it is as narrow as its header; screen readers still hear the column and row.
- The tag field no longer passes the right edge of the Details panel.
