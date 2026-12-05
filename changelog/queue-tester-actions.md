# Queue switch for testers on the API workflow — [Não lançado] (épico `epic/queue-tester-actions`, PR #4348, MCP unchanged, schema v29 unchanged)

Fast track #4346.

## Adicionado

- For whoever drives the flow (#4346): the `testador=actions` argument of `/implementar-fila`, written only by the owner (in the call or in the coordinator's chat) and carried to the successor by the copy rule (the spawner's whitelist has it). With it, every tester and retest is a dispatch of `.github/workflows/tester-api.yml` (Haiku, effort `medium`, budget US$ 10) instead of a subscription session: the "Tester on Actions" paragraph of step 3 gives the dispatch, the end detection (the `Tester API run` comment on the report sub-issue), the cost record (`painel.py cost actions-<run_id> … ctx=0`) and the fallback to a subscription session. Without the argument nothing changes.
