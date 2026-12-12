# The coordinator successor is Sonnet at effort medium — [Não lançado] (épico `epic/coordinator-effort`, PR #5228, MCP unchanged, schema v30 unchanged)

## Corrigido

- `session-spawner` ("Creation") and the fallback of `implementar-fila` ("Session switch", "In the old session") create the coordinator successor with `model` `claude-sonnet-5-5` (the exact id, not the alias) and `effort` `medium`, instead of the alias with no effort, so every successor runs at the owner's standard.
- "Check before registering" also reads the new session's `effort_level`: a missing or different effort is a mismatch (not registered, archived, then the fallback or the owner), like a model that is not Sonnet.

## Alterado

- `docs/FLOW.md` ("Queue supervision", the spawner paragraph) states the successor's model and effort.
