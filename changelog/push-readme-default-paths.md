# Queue panel: `painel.py push` renders the README with the default paths — [Não lançado] (épico `epic/push-readme-default-paths`, PR #0, MCP unchanged, schema v29 unchanged)

## Corrigido

- For whoever drives the flow: `painel.py push <store>` without `--paths` (or with `README.md` listed next to `state`) now renders `<store>/README.md` from `<store>/state`, as #4073 meant. The render skipped itself whenever `README.md` was among the pushed paths, and the default paths list it, so every coordinator push left the README stale. A push without `state` still leaves the README alone (#4208).
