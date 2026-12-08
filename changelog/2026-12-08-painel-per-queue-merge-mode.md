# Per-queue mergeMode in painel.py — 2026-12-08 (épico `epic/painel-per-queue-merge-mode`, PR #4610, MCP unchanged, schema v30 unchanged)

For those who run the delivery workflow (the owner and the agents).

## Corrigido

- `painel.py start` now accepts `--merge-mode auto|manual` to persist `meta.mergeMode` per queue, and `painel.py render-md` resolves each queue's `Merge mode` from `meta.mergeMode` before falling back to global `config/queue.json` `auto_merge` (#4609).
