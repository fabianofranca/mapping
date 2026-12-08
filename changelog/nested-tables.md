# Nested tables: a `table` column inside a `table` field, and `repeat` inside `repeat` — [Não lançado] (épico `epic/nested-tables`, PR #4588, MCP 0.110.0 (minor, provisional), schema v30 unchanged)

## Adicionado

- Specialization `formatVersion` 34: a `table` field's `columns` may hold a nested `table` column (up to 4 levels), and `examples[].values` is checked at every level (`spec.tableTooDeep` for a fifth level).
