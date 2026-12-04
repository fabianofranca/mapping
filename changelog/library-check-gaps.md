# Library check gaps (ignore, inherit, provide) — [Não lançado] (épico `epic/library-check-gaps`, stage #2405, PR #3989, MCP 0.98.2, schema v29 unchanged)

## Adicionado

- **`validate_library` warns about an `ignore` name the sheet does not have** (`ignore name not in the sheet: "<name>"`, stage #2405, decision 4): a `code` entry's `ignore`, a `variants` case's (its own sheet, else the base's) and a type source's next to `signature` are checked against the sheet's parameter `name` or call name, at the name's path; no sheet, nothing added. Script R26.21 covers it.

## Corrigido

- The `sources` messages `only allowed in a system declared in origins`, `required in a system declared in origins` and `required in a system that is not in origins` now carry their catalog codes, so a v15 specification validated in pt-BR reads them in Portuguese.
- The Help glossary's `ignore` term says where `ignore` is valid (a type source, next to `signature`, a `code` entry, a `variants` case) and that `validate_library` checks the names; the `warning` term of the library validation lists it.

## Alterado

- **MCP 0.98.2 (provisional):** patch version for the library check gaps of stage #2405. No tool, argument or error message changes; the schema stays v29.
