# Child layout fixes — [Não lançado] (épico `epic/child-layout-fixes`, PR #5719, MCP 0.138.1, schema v34)

## Corrigido

- Stage #5702 (integrated delivery with #5701, #5703, #5704 and #5705). MCP 0.138.1 (patch, provisional until the closing). No schema or format change. The entries are below, phase by phase.
- #5703 (C1): a child that asks for no space after a `fill-max` sibling no longer gets `no space left for <child>`.
- E1: the layout after an operation over many trees is back to its speed before the child layout.
- A1 (#5702): a proposal whose anchor has an alignment is no longer refused below `formatVersion` 23 nor written at 23.
- D1 (#5704): the "In the parent" error belongs to the marking it was made on; it no longer shows under another marking.
- CL1 (#5702): in the review, the hint of the New components card takes its own line when it does not fit beside the buttons, instead of wrapping one word per line past the panel.
- CL1 (#5702): a git merge with a conflict on a tag writes the proposal at `formatVersion` 20, so the app can open its review (it was written at 16 and refused).
