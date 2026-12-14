# Library format requests — [Não lançado] (épico `epic/library-format-requests`, PR #5260, MCP 0.129.0, schema v32 unchanged, spec format 42 provisional)

## Alterado

- Provisional entry: each phase adds its item here.

## Adicionado

- Component format `formatVersion` 4: the `$sum` expression adds a number expression over the rows of a `table` field (`field`, `template`, `range` `all`, `before` or `through`); `before` and `through` are the running sum inside a `repeat` over the same table, so a donut is drawn from one `table` with no auxiliary numeric fields. No format version raise; `validate_library` reports a `$sum` over a field that is not a table as `library.sumNotTable` (phase C1 of #5128).

## Corrigido

- `validate_library` level 3 and `plan_library_update` draw the inner components of `component` nodes with the library's icons and inline formats, so an inner `icon` node no longer gives a false `unknown icon` warning (a real unknown icon still warns once) (#5138).
