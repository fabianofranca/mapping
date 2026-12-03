# Pinned stages send their phase and fix jobs to runners — [Não lançado] (épico `epic/toolpin-phase-jobs`, PR #0, MCP unchanged, schema v29)

MCP unchanged. Schema unchanged (v29). Process only (fast track of #3745).

## Corrigido

- The `implementar-fila` skill now says that a row with `toolPin` creates its phases (including those of a stage that started early) and its fix as runner jobs through step 2c, never as Claude sessions; a text test keeps it.
