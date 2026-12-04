# Library check gaps (ignore, inherit, provide) — [Não lançado] (épico `epic/library-check-gaps`, stage #2405, PR #3989, MCP 0.98.2, schema v29 unchanged)

## Adicionado

- **`validate_library` warns about an `ignore` name the sheet does not have** (`ignore name not in the sheet: "<name>"`, stage #2405, decision 4): a `code` entry's `ignore`, a `variants` case's (its own sheet, else the base's) and a type source's next to `signature` are checked against the sheet's parameter `name` or call name, at the name's path; no sheet, nothing added. Script R26.21 covers it.
- **`validate_library` warns about an `inherit` name that no `provide` offers** (`no frame or component node of the library offers "<name>"`, stage #2405, decision 11): level 2, at `inherit.<key>` of the component file; the names offered are the `provide` keys of every `frame` and `component` node of the package (`repeat` templates and slot fallbacks included; a slot's `provide` does not count). A warning: the field still falls back to its default.
- **Script steps R67.11 to R67.13** (stage #2405, decision 12): `pi-sate` (the warning), `pi-enum` (the inherited value that does not fit, drawn with the default) and `pi-color` (a text under a color name leaves the Glyph with its default).

## Corrigido

- The `sources` messages `only allowed in a system declared in origins`, `required in a system declared in origins` and `required in a system that is not in origins` now carry their catalog codes, so a v15 specification validated in pt-BR reads them in Portuguese.
- The Help glossary's `ignore` term says where `ignore` is valid (a type source, next to `signature`, a `code` entry, a `variants` case) and that `validate_library` checks the names; the `warning` term of the library validation lists it.

## Alterado

- **The color scope (`$provided`) takes only colors** (stage #2405, decision 9): a value offered by a slot, a frame or a `component` node reaches `$provided` only when it is a color (`#hex`, `rgb()`, `hsl()`, `transparent`, `none`, or a `$token` that resolves to one). A text or a number never changes a `$provided` color (a frame offering `{ "content-color": "enabled" }` leaves the inner read with its `default`, or the outer color), and `inherit` still gets every offered value. No warning: sharing a name is legal.
- **The inherited value fits the inner field** (stage #2405, decisions 7 and 8): an `inherit` takes the offered value only when it fits the field's type (`number`: a number or numeric text; `enum`: one of its options, or a number whose text is one; `string` and `date`: a text, a number becomes its text). A value that does not fit is not used: the field takes its `default`, else empty, and the drawing warns `inherited value does not fit the field "<key>" (<kind>) of "<type>": <value>` (`engine.inheritedMismatch`); the engine does not repeat a warning, so the same field, type and value warn once. It replaces decision 5.2 of #3286 (an `enum` value outside the options was not refused).
- **MCP 0.98.2 (provisional):** patch version for the library check gaps of stage #2405. No tool or argument changes; the drawing warns `inherited value does not fit the field` and a text or number offer no longer reaches a `$provided` color (stage #2405, LC2); the schema stays v29.
