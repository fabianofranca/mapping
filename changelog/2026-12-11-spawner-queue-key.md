# The coordinator successor carries its queue key — 2026-12-11 (épico `epic/spawner-queue-key`, PR #5124, MCP unchanged, schema v30 unchanged)

## Alterado

- `session-spawner` ("Args whitelist") accepts `fila=<key>` when `painel.py queues <store> --key <key>` resolves it; an unknown key gets `SPAWN recusado: <token>`.
- `implementar-fila` ("Session switch"): the coordinator always puts the `fila=<key>` of its own queue in the `SPAWN coordenador … args=` line and in the fallback message, so every successor finds its queue even when the lock no longer names `anterior`; a successor that finds the lock held by a live session other than `anterior` stops without acting.
