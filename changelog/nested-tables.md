# Nested tables: a `table` column inside a `table` field, and `repeat` inside `repeat` — [Não lançado] (épico `epic/nested-tables`, PR #4588, MCP 0.110.0 (minor, provisional), schema v30 unchanged)

## Adicionado

- Specialization `formatVersion` 34: a `table` field's `columns` may hold a nested `table` column (up to 4 levels), and `examples[].values` is checked at every level (`spec.tableTooDeep` for a fifth level).
- Nested rows in an annotation (`formatVersion` 34): a row can hold sub-rows in its `table` column, up to 4 levels. The row operations reach any level (`addTableRow` takes a `parent`, `removeTableRow` removes the sub-rows with their row, `moveTableRow` moves within the row's own table), `_id` is unique in the field's whole tree, a stored `ref` to a nested row resolves, is labeled by its own table's `rowLabel` and breaks when the row is removed, and a required empty nested cell is a pending item with the nested row's id and its column.
