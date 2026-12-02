# Runner protocol for stages pinned to another harness — [Não lançado] (épico `epic/runner-protocol`, PR #3545, MCP unchanged, schema v29 unchanged)

MCP unchanged, schema unchanged.

## Adicionado

- `docs/WORKER-PROTOCOL.md` (RP1): the protocol between the queue coordinator and the runners that drive the second harness's headless CLI: roles and pinned job kinds, the job hand-off block and spawn message, the runner steps, the checks before any push, the fail-closed sandbox audit, the result report (`emit` flags, `--usage` keys and the notice line), the lease heartbeat, failure, retry and handoff, the context budget, the logs, the sign-in token, permissions, event processing, the pilot measurement and the prerequisites. Guarded by `tests/tooling/workerProtocol.test.ts`.
- `painel.py` for runner jobs (RP2): the read-only `brief` command (the job hand-off block); `emit --usage` and the ` usage <k=v,...>` suffix of the `log` line that `reconcile` writes; `config-check` rules for `context_control`, the per-tool `lease_ttl_minutes` and the `runner` object (the public `generic-runner` example gets a placeholder `runner`); the per-tool lease TTL in `claim` and `heartbeat`; the row field `review` and the `<issue digits>-code_review` job that `jobs` derives for a `concluída` row with `review=pending` (`reconcile` sets `review=done` on its done result and never turns the finished row into `falhou` or `esperando dono`). Covered by `tests/tooling/queueJobsRunner.test.ts`.
- `scripts/ci/runnerAudit.mjs` and `scripts/ci/runnerSteps.mjs` (RP3): the fail-closed sandbox audit of a runner run folder (one summary line, exit 0, 1 or 2) and the mechanical steps of one headless run (the private script, the audit, the scope check, the gates, `usage.json` and one JSON summary line). The risk triggers gain the `queue-runner` skill, `docs/WORKER-PROTOCOL.md` and the two scripts, in `scripts/ci/riskTriggers.mjs` and in "Detailing effort" of `detalhar-backlog`. Covered by `tests/tooling/runnerAudit.test.ts`, `tests/tooling/runnerSteps.test.ts` and `tests/tooling/riskTriggers.test.ts`.

## Alterado

- `docs/HARNESSES.md` › "Discovery": queue runners and the headless CLI they drive follow `docs/WORKER-PROTOCOL.md` and read `AGENTS.md` and the skill files explicitly.
- `painel.py`: a `toolPin` applies only to the job kinds that the pinned tool's `routing.job_kinds` lists (with no list, to every kind) and never to `code_review`; the other jobs of the row route as unpinned, and `jobs` no longer prints `pinned to <tool>: missing <cap>` for them.
