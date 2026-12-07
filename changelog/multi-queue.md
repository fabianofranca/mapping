# Multi-queue over a shared store — [Não lançado] (épico `epic/multi-queue`, PR #4550, MCP unchanged, schema v30 unchanged)

For those who run the delivery workflow (the owner and the agents).

## Adicionado

- Multi-queue workflow documentation in `docs/PROCESS.md`, `docs/FLOW.md`, `supervisionar-fila` and `via-rapida`: explicit stage entry by owner command (`take #<n>`), per-queue owner merge approval, queue selection by key (`fila=<key>`, `MAPPING_QUEUE`, single queue of the login), single project supervisor reading all queues and sending `SUP-<n>` only to the default queue, and shared preview and CI capacity (MQ5, #4548).
