# Materialized defects: stored child keeps its parent on a nudge, loose plugin overlay, text tolerance for size notices — [Não lançado] (épico `epic/materialized-defects`, PR #3830, MCP 0.93.0, schema v29 unchanged)

## Alterado

- Records opened with the epic; each phase adds its own item.

## Corrigido

- Dragging a stored child a few pixels by the part outside its slot, or while its parent's layer is hidden, keeps its parent and slot; it becomes loose only when dropped completely off its parent.
- A format plugin can leave a node loose (`update_marking` `parent: null`); the SDUI FAB keeps its `bottom-end` anchor on a screen whose content reaches it (#3289, MD2 #3774)

## Adicionado

- `parent` and `slot` in a format plugin's `update_marking`, with the MCP's own rules (`docs/PLUGIN-FORMAT.md#the-result-of-parse`); `create_marking` still refuses `parent`. Plugin contract stays 1: an older MCP or app refuses a result that uses them with `plugin-output-invalid` (MD2 #3774)
