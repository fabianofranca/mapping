# Child layout — [Não lançado] (épico `epic/child-layout`, PR #5606, MCP 0.136.0, schema v34)

## Alterado

- Stage #5491 (integrated delivery with #5497, #5514 and #5498): in progress. The entry is written phase by phase.

## Adicionado

- Schema v34: a marking carries the child's own layout, `align`, `justify`, `weight` and `span`, set in Details › In the parent, by `create_marking`/`update_marking`, the tree tools and proposals (`formatVersion` 23). Nothing reads them in the drawing yet (phase A2).
- A materialized marking placed by a laid-out parent may lie outside its container at its real layout position (a long list draws its last items below the screen edge), keeps its container and stored parent, and is no longer reported or repaired as `rect-out-of-image`. A stored project whose children were pushed back inside lists them as **Size differs from its materialization**, and Fit puts them back outside (phase D1; the clip is D2).
