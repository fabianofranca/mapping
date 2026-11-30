# Completion rules defined by the specialization — [Não lançado] (épico `epic/completion-rules`, PR #3339, MCP 0.83.0, schema v27 unchanged, specialization formatVersion next free)

## Adicionado

- `completion` on a `string` field and column in a new specialization `formatVersion` (28): rules (`after`, `items`, `itemsBy`, `insert`) that give the suggestions from the text before the cursor. The app's import, `validate_specialization` and `validate_library` validate it with the same code (the version gate, the pattern, the capture group, the items and the `insert` placeholders), the `{ "$tokens": … }` items expand when the specialization is read and the file keeps them as written, and `completionContext` resolves the list for a cursor (CP2).
- The linear-time pattern engine behind `after` (a subset of the JavaScript regex syntax; no backreference, lookahead or lookbehind): the same parser validates the file and resolves the cursor, so no pattern can hang the page (CP1).
- The completion rules in the single-line field (the Details field, table cells and the Catalog Playground): `<` lists the tags with an empty prefix, a pick writes the rule's `insert` template (`<d` gives `<div></div>` with the cursor inside), the list reopens after a pick when a rule has items, and with no matching rule the field lists `suggestions` and the `linkedRef` targets as before. A pick never saves and one confirm is one undo entry (CP3).
- The suggestion list in the multiline editor of the Details panel: the rules, `suggestions` and `linkedRef` list below the textarea with the keys of the single-line field (Enter picks, ↑/↓ move, Esc closes and the next Esc reverts, Tab, ←, →, Home and End close; the list opens by typing, Ctrl+Space and a click on the empty field, never by ↑/↓), and a `linkedRef` pick writes the text and the `ref` in one undo entry (CP4).
- The fixture `tests/fixtures/completion/` (`completion.spec.json`, `formatVersion` 28: `tokens` with the group `css`, the **Html block** type with the `markup` field, the `snippets` table column and the `size` number) and `tests/model/completionFixture.test.ts`, which pins the lists, the texts after each pick and the cursor positions; script R64 "Completion rules in text fields" in `docs/TESTING.md` (16 steps, in block 8 of the full round) and the tester's directed round R0, R14, R52.1 and R64 (36 steps) (CP5).

## Alterado

- The `dist/index.html` ceiling rose 32 KiB, from 2867200 to 2899968, by the budget rule; above the limits, `bug` #3344 for the owner to review
- The `dist/index.html` ceiling rose 48 KiB, from 2899968 to 2949120, by the budget rule; above the limits, `bug` #3372 for the owner to review
