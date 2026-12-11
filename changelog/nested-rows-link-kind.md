# Nested rows and the link value kind — [Não lançado] (épico `epic/nested-rows-link-kind`, PR #5016, MCP 0.122.0, schema v30 unchanged)

## Adicionado

- A `$join` and a runs table inside a `repeat`'s `template`, at any level, read the sub-table of the current row (or of an enclosing row, or a top-level `table` field), the inner columns first; the runs of runs tables count toward the 2000 rows in all, and `$join cannot be nested` and `$join is not allowed inside a polyline` still refuse (#4134, A1).

## Alterado

- The runs that a runs table expands count toward the 2000 template rows in all, at every level and a top-level runs table included; past it the drawing warns once `repeats limited to 2000 rows in all: <text node name>` (#4134, A1).
