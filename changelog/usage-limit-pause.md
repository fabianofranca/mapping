# Usage limit pause — [Não lançado] (épico `epic/usage-limit-pause`, PR #4490, MCP unchanged, schema v30 unchanged)

## Adicionado

- `painel.py` (queue panel script of the `implementar-fila` skill) gains the `quota` command, which records the usage-limit reading of `get_session` or of a `rate_limit_event` per limit type (`five_hour`, `seven_day`) with its status, reset time and utilization, logs a `quota:` line only when a type appears or its status, reset or credit use changes, shows it in `show` as the `quota:` line, and prints when to schedule, replace or cancel the reset wake-up (`quota wake-up:` line; `quota --wakeup <id> --at <ISO>` / `--wakeup none` record or clear it). (QL1, #4471)
