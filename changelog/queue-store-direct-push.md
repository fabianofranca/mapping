# Queue state published straight to the store — [Não lançado] (épico `epic/queue-store-direct-push`, PR #3485, MCP unchanged, schema v28 unchanged)

MCP unchanged.

## Alterado

- The `implementar-fila` coordinator, and every successor, publishes the queue state with `painel.py push` straight to the store's `main`: a normal push, never forced, with no pull request per write. Code changes in `fabianofranca/mapping` still go through branches and pull requests. The `supervisionar-fila` handoff push follows the same rule (#3484).
