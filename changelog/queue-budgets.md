# Phase sessions still end above the 300 thousand context ceiling — [Não lançado] (épico `epic/queue-budgets`, PR #3829, MCP unchanged, schema v29 unchanged)

## Alterado

- Records opened with the epic; each phase adds its own item.
- For whoever drives the flow: a phase session now gets the context hook notice and the PR gate above 240 thousand (was 270), is told to hand over even with its last PR open above 270 thousand (was 300), and a call that crosses 270 thousand gets the notice at once; the coordinator's check "Phase above 270 thousand" follows, and the 300 thousand ceiling is unchanged (#3015).
- For whoever drives the flow: a stage `esperando dono` with a phase still open now keeps its stage slot (`takes_slot` in `painel.py`, used by `Vagas k/N`, `começar agora:` and the README line), so a stage waiting for the owner no longer lets another stage start on top of its running phases; the slot is freed when its last open phase leaves `open`, or at once when it has none (a merge asked of the owner). `tests/tooling/queueOwnerWaitSlot.test.ts` holds the totals (`paralelo` stage slots, `paralelo` × phase slots phase sessions) over a table of states; `falhou` and `esperando entrega` keep their accounting (#3015, absorbed #3676).
