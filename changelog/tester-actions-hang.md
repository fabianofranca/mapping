# Tester on Actions hang guard — [Não lançado] (épico `epic/tester-actions-hang`, PR #4498, MCP unchanged, schema v30 unchanged)

## Corrigido

- The `tester-api.yml` run no longer hangs until the 90-minute job timeout when a background subagent keeps the CLI alive: the `claude -p` call runs under `timeout` (80 minutes) and `--max-turns`, the prompt tells the tester to leave no subagent running in the background, and the run's comment now shows the exit code and the last 20 lines of the error output when there is no result (bug #4497).
