# Plain creation ~2.3x slower after BL2 of #3560: batchPerf and performance budgets lack headroom — [Não lançado] (épico `epic/plain-creation-speed`, PR #3828, MCP patch 0.92.1, schema v29 unchanged)

## Corrigido

- Creating plain markings in a large project (in the app and in MCP batches) is back to its earlier speed; since MCP 0.90.1 it cost about twice as much.

## Alterado

- Records opened with the epic; each phase adds its own item.
