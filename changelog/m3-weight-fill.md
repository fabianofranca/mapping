# Material 3 writes Modifier.weight(…, fill = false) — [Não lançado] (épico `epic/m3-weight-fill`, PR #5907, MCP 0.141.1, schema v35)

## Alterado

- The Material 3 library's Compose code hint (`get_code_hints`) writes `Modifier.weight(…, fill = false)` for a child of a `Row` or `Column` that takes only what it needs and shrinks (`weightFill: false`); with the weight alone it still writes `Modifier.weight(…)`. The library is at version 28: update it to get the new line.
