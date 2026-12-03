# Phase sessions still end above the 300 thousand context ceiling — [Não lançado] (épico `epic/queue-budgets`, PR #3829, MCP unchanged, schema v29 unchanged)

## Alterado

- Records opened with the epic; each phase adds its own item.
- For whoever drives the flow: a phase session now gets the context hook notice and the PR gate above 240 thousand (was 270), is told to hand over even with its last PR open above 270 thousand (was 300), and a call that crosses 270 thousand gets the notice at once; the coordinator's check "Phase above 270 thousand" follows, and the 300 thousand ceiling is unchanged (#3015).
