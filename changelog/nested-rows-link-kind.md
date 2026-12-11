# Nested rows and the link value kind — [Não lançado] (épico `epic/nested-rows-link-kind`, PR #5016, MCP 0.122.0, schema v30 unchanged)

## Adicionado

- A `$join` and a runs table inside a `repeat`'s `template`, at any level, read the sub-table of the current row (or of an enclosing row, or a top-level `table` field), the inner columns first; the runs of runs tables count toward the 2000 rows in all, and `$join cannot be nested` and `$join is not allowed inside a polyline` still refuse (#4134, A1).
- `{ "$valueKind": [<text>, "link"] }`: true when the trimmed text is a link that opens (not exclusive: a link is still `text`) (#4134, B1).
- A `polyline` inside a `repeat`'s `template`, at any level, draws the sub-table of the current row, and the new `range` key (the literal `"own"` or `"shared"`) puts the series of one `repeat` on one scale: each bound it does not declare is the minimum or maximum over every row of the nearest enclosing `repeat`. `slot` stays refused in a `repeat` (#4134, A2).
- The test package `tests/fixtures/nested-rows` (Series chart, Metric table, Option groups and Rich rows) and the script R119, "Tables inside a row: polyline, `$join` and the runs table", for the cloud tester (#4134, A3).

## Alterado

- The runs that a runs table expands count toward the 2000 template rows in all, at every level and a top-level runs table included; past it the drawing warns once `repeats limited to 2000 rows in all: <text node name>` (#4134, A1).
- `action.open` trims its address: `https://example.com` opens `https://example.com`, and a blank address is no link and no warning (#4134, B1).
- The notes library is version 11: a link row of the note is drawn as a link (icon and color) exactly when a click opens it, through the `link` kind; the rest draws as plain text in the key color (#4134, B2).

## Corrigido

- A note's link row with a stray space or a bare `https://` no longer looks clickable and does nothing with an `invalid value in action.open` warning (#4134, B2).
