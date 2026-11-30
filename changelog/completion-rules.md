# Completion rules defined by the specialization — [Não lançado] (épico `epic/completion-rules`, PR #3339, MCP 0.81.0, schema v27 unchanged, specialization formatVersion next free)

## Adicionado

- `completion` on a `string` field and column in a new specialization `formatVersion` (28): rules (`after`, `items`, `itemsBy`, `insert`) that give the suggestions from the text before the cursor. The app's import, `validate_specialization` and `validate_library` validate it with the same code (the version gate, the pattern, the capture group, the items and the `insert` placeholders), the `{ "$tokens": … }` items expand when the specialization is read and the file keeps them as written, and `completionContext` resolves the list for a cursor (CP2).
- The linear-time pattern engine behind `after` (a subset of the JavaScript regex syntax; no backreference, lookahead or lookbehind): the same parser validates the file and resolves the cursor, so no pattern can hang the page (CP1).

## Alterado

- The `dist/index.html` ceiling rose 32 KiB, from 2867200 to 2899968, by the budget rule; above the limits, `bug` #3344 for the owner to review
