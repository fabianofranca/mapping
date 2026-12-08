# Swarm operational resilience rules in `docs/HARNESSES.md` — 2026-12-08 (épico `epic/swarm-ops-resilience-docs`, PR #4618, MCP unchanged, schema v30 unchanged)

For those who run the delivery workflow (the owner and the agents).

## Alterado

- Shared-board swarm documentation in `docs/HARNESSES.md` now records operational resilience rules for silent worker stalls (`waiting` without `post_message`), mid-swarm environment restarts (`killed` roster and atomic lock takeover), and coordinator GitHub Actions CI waits (#4617).
