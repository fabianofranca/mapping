# Material 3 delivery: icon fields, slots, usage, design — [Não lançado] (épico `epic/material3-v23`, PR #5354, MCP 0.131.0, schema v32, spec format v43)

## Adicionado

- **Generic format resources (A1, #5340):** specialization `formatVersion` 43 allows a `map-values` step into a field that became an `icon`, a `null` translation in `code.<platform>.values` (the argument is left out), one argument per parameter (the first field with a value) and `{hex}` in `formats` on a `color` field; `get_code_hints` follows, and libraries of version 42 or lower give the same hints as before.
- _(each phase adds its item)_
