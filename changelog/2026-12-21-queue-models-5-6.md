# The queue runs on the 5.6 models by exact id — 2026-12-21 (épico `epic/queue-models-5-6`, PR #5728, MCP unchanged, schema v34 unchanged)

For whoever drives the delivery workflow (#5727).

## Alterado

- The coordinator successor is created on `claude-sonnet-5-6` and the supervisor on `claude-opus-5-6` (`implementar-fila`, `session-spawner`, `supervisionar-fila`, `docs/FLOW.md` and the default `tier_map` of `painel.py`), with the same efforts. Haiku 5.5 stays.
- "Check before registering" of `implementar-fila` compares the successor with `claude-sonnet-5-6`, not only with the Sonnet family. A session spawner opened before this change still creates the 5.5 models: open a new chat with `/session-spawner` after the merge.
- Every session the workflow creates (phase, fix, sync, closing, fast track, detailing, reviewer) gets the exact model id, never the alias. "For the phase session" of `docs/FLOW.md` holds the ids, and `tests/tooling/queueModelIds.test.ts` fails on a text that names another version.
- `painel.py cost` warns when `model=` is an alias and `served=` is missing (it still writes), and the archiving step of `implementar-fila` asks for `served=`.
