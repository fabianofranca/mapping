# Child layout — [Não lançado] (épico `epic/child-layout`, PR #5606, MCP 0.136.0, schema v34)

## Alterado

- Stage #5491 (integrated delivery with #5497, #5514 and #5498): in progress. The entry is written phase by phase.
- C1 (#5537): inside a component, a `row`/`column` passes the space in children order (each unweighted child gets what is left after the earlier ones and the gaps); a `hug` text wraps at its space and measures `min(single line, space)`; px and `hug` children are cut to the space on the width (the height stays a warning) and the floors yield to it; the `ellipsis` shrink is now a case of that cut. Projects with rows, columns and long texts list "Size differs from its materialization" until fitted.
- C2 (#5539): the screen without geometry (`layoutScreen`) follows the same rule: a `row` passes the space in children order on its main axis and a `column` the content on its cross axis, and px and `hug` children are cut to it (a long text wraps).

## Adicionado

- Schema v34: a marking carries the child's own layout, `align`, `justify`, `weight` and `span`, set in Details › In the parent, by `create_marking`/`update_marking`, the tree tools and proposals (`formatVersion` 23). Nothing reads them in the drawing yet (phase A2).
- A materialized marking placed by a laid-out parent may lie outside its container at its real layout position (a long list draws its last items below the screen edge), keeps its container and stored parent, and is no longer reported or repaired as `rect-out-of-image`. A stored project whose children were pushed back inside lists them as **Size differs from its materialization**, and Fit puts them back outside (phase D1; the clip is D2).
- Arrange reads the child's own `align`, `justify`, `weight` and `span` (stage #5491, phase A2): `align`/`justify` override the slot's for that child (a `row` or `column` cross axis, a plain `none` slot, a `grid` cell), a marking `weight` beats the component's root `weight` with the same floors and caps, and a `span` covers that many tracks of a `grid` slot with the gaps between them. The layout cache counts the four keys among a tree's inputs, so a change lays the tree out in the same undo entry.
- Component `formatVersion` 5 (`component (provisional)`): the sizing value `"fill-max"` in a template node's `width`/`height` and in the root `sizing` takes the whole space the parent passes, in children order and never as a weight (Compose's `fillMaxWidth`/`fillMaxHeight`); off the main axis of a `row`/`column` it equals `fill`. In a lower version the literal is `only allowed with formatVersion 5` and by expression it falls back with `invalid value in width: fill-max`. The Arrange of a materialized marking reads it in phase B2 (phase B1).
