# Child layout — [Não lançado] (épico `epic/child-layout`, PR #5606, MCP 0.136.0, schema v34)

## Alterado

- Stage #5491 (integrated delivery with #5497, #5514 and #5498): in progress. The entry is written phase by phase.
- C1 (#5537): inside a component, a `row`/`column` passes the space in children order (each unweighted child gets what is left after the earlier ones and the gaps); a `hug` text wraps at its space and measures `min(single line, space)`; px and `hug` children are cut to the space on the width (the height stays a warning) and the floors yield to it; the `ellipsis` shrink is now a case of that cut. Projects with rows, columns and long texts list "Size differs from its materialization" until fitted.
- C2 (#5539): the screen without geometry (`layoutScreen`) follows the same rule: a `row` passes the space in children order on its main axis and a `column` the content on its cross axis, and px and `hug` children are cut to it (a long text wraps).

## Adicionado

- Schema v34: a marking carries the child's own layout, `align`, `justify`, `weight` and `span`, set in Details › In the parent, by `create_marking`/`update_marking`, the tree tools and proposals (`formatVersion` 23). Nothing reads them in the drawing yet (phase A2).
