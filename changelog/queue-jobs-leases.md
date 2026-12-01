# Multi-agent queue jobs, leases, routing and reconciler — [Não lançado] (MCP unchanged, schema v27 unchanged)

MCP unchanged, schema unchanged.

## Adicionado

- `painel.py config-check` validates `config/queue.json` (including `job_board` and `max_attempts` defaults) and `config/tools.json` (tool IDs, `max_slots`, capabilities, semantic model tiers, `tier_map`, and routing filters) (#3445).
- `painel.py jobs` derives deterministic, byte-stable job files (`jobs/<id>.json`, schema `v: 1`) from queue state with semantic tiers, efforts, capability requirements (`claude-design` checked on `docs/design-system/<name>.md`), and design-wait slot exclusion (#3445).
- `painel.py next --tool` selects eligible jobs by capabilities, semantic tiers, per-tool `max_slots`, `only`/`prefer` routing filters, and `toolPin`; `painel.py pin` sets or clears `toolPin` inside `apply` transactions and `jobs` flags missing capabilities on pinned tools (#3446).
- `painel.py claim`, `heartbeat`, `release`, and `emit` implement optimistic Git-locked leases (with stale-lease replacement and late-result `"late": true` per amendment A4), TTL renewals, voluntary releases, and append-only event inbox publishing (#3447).
