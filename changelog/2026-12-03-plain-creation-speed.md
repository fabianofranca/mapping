# Plain creation ~2.3x slower after BL2 of #3560: batchPerf and performance budgets lack headroom — 2026-12-03 (épico `epic/plain-creation-speed`, PR #3828, MCP 0.93.1, schema v29 unchanged)

## Corrigido

- Creating plain markings in a large project (in the app and in MCP batches) is back to its earlier speed; since MCP 0.90.1 it cost about twice as much (PC1).

## Alterado

- The hierarchy settle looks items up without rebuilding the project index, the MCP batch drops its residual per-operation cost, and the `batchPerf` and `performance` budgets are restored to their earlier headroom (PC1).
- The manual test scripts R12.1, R57.1 and R57.7 follow the current clipping strip warnings, with a guard test (SM1, SM2, CL1).
