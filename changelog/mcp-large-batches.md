# MCP large batches — [Não lançado] (épico `epic/mcp-large-batches`, PR #3594, MCP 0.89.2, schema v29 unchanged)

## Alterado

- A batch lays the materialized trees out at its flushes (before an operation that may read their geometry, and once at the end) instead of after every operation, so batches of renames, annotation value edits, layer and project operations and creations inside plain markings plan in a fraction of the time (250 renames in one Box: 16× faster), with the same results (`plan_changes`, `propose_changes`, `revise_proposal`, `render_container` and `render_marking` with a batch). A creation inside a component still lays out per operation. Stage #3560.
