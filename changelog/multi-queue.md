# Multi-queue over a shared store — [Não lançado] (épico `epic/multi-queue`, PR #4550, MCP unchanged, schema v30 unchanged)

For those who run the delivery workflow (the owner and the agents).

## Adicionado

- Multi-queue store registry (`config/queues.json`) with random keys (`q-<8 hex>`), `painel.py queue-add` and `queues` (`--login`, `--key`), store root lookup for guest queue folders, per-queue `README.md` sections (`## Queue <label> (<key>, @<login>)`), `show` `queue:` header with multiple queues, `queues`/`reservations` default push paths, `reservations/` store layout, and `pin` guard in guest folders (#4544).
