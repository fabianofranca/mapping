# Queue Git store — [Não lançado] (épico `epic/queue-git-store`, PR #0, MCP unchanged, schema v27 unchanged)

MCP unchanged.

## Adicionado

- `painel.py` gains four Git-backed queue store subcommands (`init-store`, `pull`, `push` with optimistic rebase retries, and `migrate-store` supporting `--mode copy` and `--mode import`), all implemented with the Python 3 standard library only and rejected inside `apply` batches (#3407).
