# Child layout — [Não lançado] (épico `epic/child-layout`, PR #5606, MCP 0.136.0, schema v34)

## Alterado

- Stage #5491 (integrated delivery with #5497, #5514 and #5498): in progress. The entry is written phase by phase.
- C1 (#5537): inside a component, a `row`/`column` passes the space in children order (each unweighted child gets what is left after the earlier ones and the gaps); a `hug` text wraps at its space and measures `min(single line, space)`; px and `hug` children are cut to the space on the width (the height stays a warning) and the floors yield to it; the `ellipsis` shrink is now a case of that cut. Projects with rows, columns and long texts list "Size differs from its materialization" until fitted.
- A3 (#5541): Arrange passes the space in children order to every materialized marking in a `row` or `column` slot: each unweighted child gets what is left after the earlier ones and the gaps, the cross axis is the content, weighted children share the rest; a px child is cut to its space, a `hug` child is measured within it (a text wraps) and the floors yield down to one image pixel. A `hug` parent is limited by its own space, not its box; a scrolling axis and an `itemSize` slot pass no limit. A child the space ran out before is left one pixel with the warning `no space left for <child>`. Two fixed 136-wide children in a `row` 200 wide with `gap` 8 are 136 and 56. Projects with rows, columns and long texts list **Size differs from its materialization** until fitted.

## Adicionado

- Schema v34: a marking carries the child's own layout, `align`, `justify`, `weight` and `span`, set in Details › In the parent, by `create_marking`/`update_marking`, the tree tools and proposals (`formatVersion` 23). Arrange now reads them (phase A2, below).
- Arrange reads the child's own `align`, `justify`, `weight` and `span` (stage #5491, phase A2): `align`/`justify` override the slot's for that child (a `row` or `column` cross axis, a plain `none` slot, a `grid` cell), a marking `weight` beats the component's root `weight` with the same floors and caps, and a `span` covers that many tracks of a `grid` slot with the gaps between them. The layout cache counts the four keys among a tree's inputs, so a change lays the tree out in the same undo entry.
