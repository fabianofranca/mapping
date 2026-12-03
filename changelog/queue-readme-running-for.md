# Queue README: running time per stage — [Não lançado] (épico `epic/queue-readme-running-for`, PR #3708, MCP unchanged, schema v29 unchanged)

MCP unchanged, schema unchanged.

## Adicionado

- The queue store's `README.md` ("Active & Waiting Queue", `painel.py render-md`) gains a `Running for` column after `Status`: the time from `started` to the README's `Updated:` moment (`40m`, `5h 12m`, `1d 3h`), plus the age of the current step from `childAt` when the row has a child (`5h 12m (step 40m)`); a row without `started` shows `—`. Covered by `tests/tooling/queueRenderMd.test.ts`. Closes #3552.
