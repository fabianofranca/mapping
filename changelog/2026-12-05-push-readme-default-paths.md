# Queue panel: `painel.py push` renders the README with the default paths — 2026-12-05 (épico `epic/push-readme-default-paths`, PR #4218, MCP unchanged, schema v29 unchanged)

## Corrigido

- For whoever drives the flow: `painel.py push <store>` without `--paths` (or with `README.md` listed next to `state`) now renders `<store>/README.md` from `<store>/state`, as #4073 meant. The render skipped itself whenever `README.md` was among the pushed paths, and the default paths list it, so every coordinator push left the README stale. A push without `state` still leaves the README alone (#4208).
