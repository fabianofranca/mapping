# MCP large batches — [Não lançado] (épico `epic/mcp-large-batches`, PR #3594, MCP 0.89.2, schema v29 unchanged)

## Alterado

- Large batches of materialized markings plan in a fraction of the time and give the same results: the batch lays out the materialized trees only before an operation that reads their geometry and once at the end, instead of after every operation (`plan_changes`, `propose_changes`, `revise_proposal`, `render_container` and `render_marking` with a batch). Stage #3560.
