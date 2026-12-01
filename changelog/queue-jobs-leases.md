# Multi-agent queue jobs, leases, routing and reconciler — [Não lançado] (épico `epic/queue-jobs-leases`, MCP unchanged, schema v27 unchanged)

MCP unchanged, schema unchanged.

## Adicionado

- `painel.py config-check` validates `config/queue.json` (including `job_board` and `max_attempts` defaults) and `config/tools.json` (tool IDs, `max_slots`, capabilities, semantic model tiers, `tier_map`, and routing filters) (#3445).
- `painel.py jobs` derives deterministic, byte-stable job files (`jobs/<id>.json`, schema `v: 1`) from queue state with semantic tiers, efforts, capability requirements (`claude-design` checked on `docs/design-system/<name>.md`), and design-wait slot exclusion (#3445).
