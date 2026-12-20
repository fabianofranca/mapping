# Child layout — [Não lançado] (épico `epic/child-layout`, PR #5606, MCP 0.136.0, schema v34)

## Alterado

- Stage #5491 (integrated delivery with #5497, #5514 and #5498): in progress. The entry is written phase by phase.

## Adicionado

- Schema v34: a marking carries the child's own layout, `align`, `justify`, `weight` and `span`, set in Details › In the parent, by `create_marking`/`update_marking`, the tree tools and proposals (`formatVersion` 23). Arrange now reads them (phase A2, below).
- Arrange reads the child's own `align`, `justify`, `weight` and `span` (stage #5491, phase A2): `align`/`justify` override the slot's for that child (a `row` or `column` cross axis, a plain `none` slot, a `grid` cell), a marking `weight` beats the component's root `weight` with the same floors and caps, and a `span` covers that many tracks of a `grid` slot with the gaps between them. The layout cache counts the four keys among a tree's inputs, so a change lays the tree out in the same undo entry.
