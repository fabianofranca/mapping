# Queue Git store — [Não lançado] (épico `epic/queue-git-store`, PR #3414, MCP unchanged, schema v27 unchanged)

MCP unchanged.

## Adicionado

- `painel.py` gains four Git-backed queue store subcommands (`init-store`, `pull`, `push` with optimistic rebase retries, and `migrate-store` supporting `--mode copy` and `--mode import`), all implemented with the Python 3 standard library only and rejected inside `apply` batches (#3407).
- `painel.py render-md` renders deterministic, GitHub Mobile-friendly Markdown for `README.md` (`--out`) and the Control Tower issue body (`--tower`, including the owner command reference and strict `owner_login` note), honoring `--config` and `--repo` and rejected inside `apply` batches (#3408).
- `painel/index.html` gains a zero-dependency standalone `fetch` adapter shim when Claude's `dash` runtime is absent, loading `queue.json`, `meta.json`, and `log.json` from `../state` (or a validated relative `?state=` override) with `{ cache: 'no-store' }` while keeping `dash.onData` mode unchanged (#3409).
- Updated `implementar-fila`, `supervisionar-fila`, `via-rapida`, and `docs/FLOW.md#queue-supervision` to use the private Git queue store (`fabianofranca/mapping-queue` and `handoffs/supervisor.md`) as primary while keeping legacy `painel=<url>` Artifact mode as fallback, and replaced tool-specific default profiles in `STORE_DEFAULT_TOOLS_CONFIG` with a generic `generic-runner` example (#3410).
