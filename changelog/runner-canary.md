# Canary for runner jobs — [Não lançado] (épico `epic/runner-canary`, PR #3700, MCP unchanged, schema v29 unchanged)

## Adicionado

- Canary D (#3670): a runner `phase` job whose ficha effort is `high` can run the second harness's headless CLI at `medium`, while the review stays at the table's level. `painel.py brief` gains `--effort <e>` (it only lowers `cli_effort`), `canario add/usar` accept a runner tool id as the `de` model, and `implementar-fila` runs `canario usar fase` right before `brief`; a failed attempt is retried without the canary. The paragraph is now "Canaries B, C and D".
