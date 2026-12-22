# Child layout fixes — 2026-12-21 (épico `epic/child-layout-fixes`, PR #5719, MCP 0.139.1, schema v35)

## Corrigido

- Stage #5702 (integrated delivery with #5701, #5703, #5704 and #5705). MCP 0.139.1 (patch). No schema or format change. The entries are below, phase by phase.
- #5703 (C1): a child that asks for no space after a `fill-max` sibling no longer gets `no space left for <child>`; a child sized by its content (`hug`, `min-content`, `max-content`) still warns when it has content, and an empty one does not at any density.
- E1: the layout after an operation over many trees is back to its speed before the child layout.
- A1 (#5702): a proposal whose anchor has an alignment is no longer refused below `formatVersion` 23 nor written at 23.
- D1 (#5704): the "In the parent" section is keyed by the marking, so its error stays with the marking it was made on whatever panel hosts it (the editor already did this).
- CL1 (#5702): in the review, the hint of the New components card takes its own line when it does not fit beside the buttons, instead of wrapping one word per line past the panel.
- CL1 (#5702): a git merge with a conflict on a tag writes the proposal at `formatVersion` 20, so the app can open its review (it was written at 16 and refused).
