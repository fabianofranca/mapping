# Child layout — [Não lançado] (épico `epic/child-layout`, PR #5606, MCP 0.136.0, schema v34)

## Alterado

- Stage #5491 (integrated delivery with #5497, #5514 and #5498): in progress. The entry is written phase by phase.
- C1 (#5537): inside a component, a `row`/`column` passes the space in children order (each unweighted child gets what is left after the earlier ones and the gaps); a `hug` text wraps at its space and measures `min(single line, space)`; px and `hug` children are cut to the space on the width (the height stays a warning) and the floors yield to it; the `ellipsis` shrink is now a case of that cut. Projects with rows, columns and long texts list "Size differs from its materialization" until fitted.

## Adicionado

- Schema v34: a marking carries the child's own layout, `align`, `justify`, `weight` and `span`, set in Details › In the parent, by `create_marking`/`update_marking`, the tree tools and proposals (`formatVersion` 23). Nothing reads them in the drawing yet (phase A2).
- A materialized marking placed by a laid-out parent may lie outside its container at its real layout position (a long list draws its last items below the screen edge), keeps its container and stored parent, and is no longer reported or repaired as `rect-out-of-image`. A stored project whose children were pushed back inside lists them as **Size differs from its materialization**, and Fit puts them back outside (phase D1; the clip is D2).
- Arrange reads the child's own `align`, `justify`, `weight` and `span` (stage #5491, phase A2): `align`/`justify` override the slot's for that child (a `row` or `column` cross axis, a plain `none` slot, a `grid` cell), a marking `weight` beats the component's root `weight` with the same floors and caps, and a `span` covers that many tracks of a `grid` slot with the gaps between them. The layout cache counts the four keys among a tree's inputs, so a change lays the tree out in the same undo entry.
- The container clips what lies past its edge (stage #5491, phase D2): the drawing of a laid-out marking that crosses the container's edge shows only its inside part, on the canvas and in the `render_container` PNG; its selected outline is drawn whole, past the edge; a click outside the container does not select it; `setMarkingRect`, the stored-parent shift and paste no longer refuse or push a laid-out member. The agent guide says it under "Content outside the image".
