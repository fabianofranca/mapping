# Multi-queue over a shared store — [Não lançado] (épico `epic/multi-queue`, PR #4550, MCP unchanged, schema v30 unchanged)

For those who run the delivery workflow (the owner and the agents).

## Adicionado

- Multi-queue store registry (`config/queues.json`) with random keys (`q-<8 hex>`), `painel.py queue-add` and `queues` (`--login`, `--key`), store root lookup for guest queue folders, per-queue `README.md` sections (`## Queue <label> (<key>, @<login>)`), `show` `queue:` header with multiple queues, `queues`/`reservations` default push paths, `reservations/` store layout, and `pin` guard in guest folders (#4544).
- Multi-queue workflow documentation in `docs/PROCESS.md`, `docs/FLOW.md`, `supervisionar-fila` and `via-rapida`: explicit stage entry by owner command (`take #<n>`), per-queue owner merge approval, queue selection by key (`fila=<key>`, `MAPPING_QUEUE`, single queue of the login), single project supervisor reading all queues and sending `SUP-<n>` only to the default queue, and shared preview and CI capacity (MQ5, #4548).
- Coordinator lock in the queue store (`painel.py lock` with `--queue`, `--session`, `--login`, `--previous`, `--release` writing/deleting `queues/<key>/coordinator.json` via optimistic Git push, 150 min default TTL overridable by `lock_ttl_minutes`), `painel.py queues --holder <id>` and live lock state in `queues`, and `lock:` line after `queue:` in `show` with two or more queues (MQ2, #4545).
- Atomic stage reservations in `reservations/stage-<n>.json` (`painel.py take`, `renew`, `drop [--force]`, and read-only `reservations`), `stage_reservation_ttl_hours` config validation (default 24 h; started rows including `falhou` never expire), Decision 20 row guard on new `row`/`reentra` in store queue folders (`no reservation: take #n first`), `reservations:`/`without reservation:` lines in `show`, and conditional `## Reservations` section in `README.md` (MQ3, #4546).
