# Multi-agent queue jobs, leases, routing and reconciler — 2026-12-01 (épico `epic/queue-jobs-leases`, PR #3478, MCP unchanged, schema v27 unchanged)

MCP unchanged, schema unchanged.

## Adicionado

- `painel.py config-check` validates `config/queue.json` (including `job_board` and `max_attempts` defaults) and `config/tools.json` (tool IDs, `max_slots`, capabilities, semantic model tiers, `tier_map`, and routing filters) (#3445).
- `painel.py jobs` derives deterministic, byte-stable job files (`jobs/<id>.json`, schema `v: 1`) from queue state with semantic tiers, efforts, capability requirements (`claude-design` checked on `docs/design-system/<name>.md`), and design-wait slot exclusion (#3445).
- `painel.py next --tool` selects eligible jobs by capabilities, semantic tiers, per-tool `max_slots`, `only`/`prefer` routing filters, and `toolPin`; `painel.py pin` sets or clears `toolPin` inside `apply` transactions and `jobs` flags missing capabilities on pinned tools (#3446).
- `painel.py claim`, `heartbeat`, `release`, and `emit` implement optimistic Git-locked leases (with stale-lease replacement and late-result `"late": true` per amendment A4), TTL renewals, voluntary releases, and append-only event inbox publishing (#3447).
- `painel.py reconcile` processes inbox events in a single `apply` transaction, archives rejected and stale events, handles retries/handoffs and non-failure stale lease expiry with `expiries` tracking (amendment A5), syncs `paralelo`, rewrites `jobs/`, prunes orphan leases, and renders `README.md` and `--tower` (#3448).
- `painel.py init-store` writes `.github/workflows/reconcile.yml` from `STORE_RECONCILE_WORKFLOW` and supports `--sync-workflow`; `.claude/skills/implementar-fila/SKILL.md` documents the multi-tool job board under `## Panel` (#3449).
