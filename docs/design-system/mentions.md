# Mention people: `@` in note and conversation text, a `person` field type and "Mentions to you" on opening the project — [Não lançado] (épico `epic/mentions`)

## Pendências

- **MN4 (Details):** `MentionChip` (the `Avatar` `sm` and the current name in a pill, `radius-full` on `color-selection-muted`), `MentionText`/`MentionBox` (the chips view laid over the editor of a `mentions` field while it is not focused; the single-line and the multiline editors) and `PersonField` with its picker (the **Add person** `IconButton` `plus`, a filter `TextField`, rows of `MentionChip` and email, a "From conversations" group and a "Use <email>" row). The `@` list is the existing `SuggestionPanel` with a person item (`Avatar` `sm`, name, email). New classes in `src/theme/details.css`: `.mention-chip`, `.mention-box`, `.mention-box-view`, `.person-field`, `.person-picker-body`, `.person-list`, `.person-row`, `.person-group`, `.person-empty`; no new token.
