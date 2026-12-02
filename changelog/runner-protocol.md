# Runner protocol for stages pinned to another harness — [Não lançado] (épico `epic/runner-protocol`, PR #3545, MCP unchanged, schema unchanged)

MCP unchanged, schema unchanged.

## Adicionado

- `docs/WORKER-PROTOCOL.md` (RP1): the protocol between the queue coordinator and the runners that drive the second harness's headless CLI: roles and pinned job kinds, the job hand-off block and spawn message, the runner steps, the checks before any push, the fail-closed sandbox audit, the result report (`emit` flags, `--usage` keys and the notice line), the lease heartbeat, failure, retry and handoff, the context budget, the logs, the sign-in token, permissions, event processing, the pilot measurement and the prerequisites. Guarded by `tests/tooling/workerProtocol.test.ts`.

## Alterado

- `docs/HARNESSES.md` › "Discovery": queue runners and the headless CLI they drive follow `docs/WORKER-PROTOCOL.md` and read `AGENTS.md` and the skill files explicitly.
