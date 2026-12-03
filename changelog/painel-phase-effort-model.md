# painel.py reads the phase effort of "<Model> <effort>" — [Não lançado] (épico `epic/painel-phase-effort-model`, MCP unchanged)

Fast track #3752. MCP unchanged, schema unchanged.

## Corrigido

- `painel.py`: a `fases=` item written as `PM2:#3575:Sonnet high` now derives `high` (the last word of the third part is the effort), so a runner job gets its `effort`, `cli_effort` and `review: /code-review high`, the closing job is derived at `high`, and canary D's `usar` sees the right effort. Before, only a bare effort (`high`) was read and anything else became `medium` in silence.
- `painel.py jobs` now prints `ficha: <issue> fases= item <item> has no known effort (…; used medium)` for a third part that names no known effort, so the coordinator fixes the ficha.
