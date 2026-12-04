# Coordinator chat title marks the last of the lineage — 2026-12-04 (épico `epic/coordinator-title-last`, PR #4005, MCP unchanged, schema v29 unchanged)

## Alterado

- the queue coordinator's chat title now ends with ` · último da linhagem` when the coordinator cannot create a coordinator successor (`lineage.depth + 2 > lineage.limit`), for example `Fila — coordenador 68 · linhagem 7/8 · último da linhagem`; `1. Start` sets it from the coordinator's own `read-session` and `Session switch` gives the successor's title the same suffix when `<d> + 2 > <limit>`; the lineage arithmetic and the "Lineage limit" rule are unchanged
