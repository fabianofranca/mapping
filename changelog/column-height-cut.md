# The column cuts the height as the row cuts the width — [Não lançado] (épico `epic/column-height-cut`, PR #5675, MCP unchanged, schema v34 unchanged)

## Alterado

- Stage #5611, HC1 (#5612): the template cuts the height as it cuts the width: a `column` without `wrap` passes and cuts the height in children order, a `row` cuts its children's height to its content, and a text cut on the height draws the lines that fit; `text larger than the box` compares the lines with the height the text asked for, so the cut alone never gives it (the column gives `content larger than the box`). A `hug` frame cut to its space now warns `content larger than the box` itself (the inner frame, for example `content` of a button), where the outer frame warned before. Projects list "Size differs from its materialization" for the cut sizes until fitted.
- Stage #5611, HC2 (#5613): `layoutScreen` cuts the height too: a `column` instance passes and cuts its children's height in children order (two 136-high children in a 200-high column with `gap` 8 give 136 and 56) and a `row` cuts its children's height to its content, as Arrange already did (checked by test, and idempotent).
- Stage #5611: HC3 adds its entry.
