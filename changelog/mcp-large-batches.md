# MCP large batches — [Não lançado] (épico `epic/mcp-large-batches`, PR #3594, MCP 0.89.2, schema v29 unchanged)

## Alterado

- A batch lays the materialized trees out at its flushes (before an operation that may read their geometry, and once at the end) instead of after every operation, so batches of renames, annotation value edits, layer and project operations and creations inside plain markings plan in a fraction of the time (250 renames in one Box: 16× faster), with the same results (`plan_changes`, `propose_changes`, `revise_proposal`, `render_container` and `render_marking` with a batch). A creation inside a component still lays out per operation. Stage #3560.
- A creation `inside` a Box no longer rebuilds the project's index for each intermediate version: the index, the short codes, the materialized ids, the stored structure and the layout and settle deltas follow the change (a few items) instead of the whole project. In a project of 10,000 markings a creation went from ~175 ms to ~8–13 ms (1,000 creations in 40 Boxes: ~13 s). The batch is still above linear inside one Box because each creation lays out its Box's whole tree (bug #3596). Stage #3560.
