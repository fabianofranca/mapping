# CI test time — the product shards split and load timeouts (A), the queue tooling tests on a forked harness in their own CI job (B): integrated delivery of #4717 and #4768 — [Não lançado] (épico `epic/test-time`, PR #4779, MCP unchanged, schema v30 unchanged)

## Alterado

- Stage in progress (#4717, with #4768): CI test time — the product shards split and load timeouts (A), the queue tooling tests on a forked harness in their own CI job (B): integrated delivery of #4717 and #4768. The entries of each phase are added as the phases land.
- Every `painel.py` test file (68 files of `tests/tooling`) now runs the panel through the forked-worker harness; 5 files keep a real process (B2, #4775).
- CI test time (INT, #4777): the queue tooling tests run in their own `queue-tests` job, only when the PR touches a queue or process file (`queue-paths`), and always on an epic PR to `main` and in the Deploy; the product `test` job runs in five shards (`test (1)` to `test (5)`) instead of four, balanced by the regenerated `tests/support/durations.json`; the heavy test files were split (A1, A2). Measured on three runs of the same commit: the shards took 5.1 to 8.0 min (medians 6.4, 5.1, 6.4, 6.3 and 7.7 min), against 8.5 to 15.2 min before; `queue-tests` took 1.3 to 1.5 min. The `test` timeout went from 25 to 17 min and `queue-tests` is 3 min.
- `R25.130` of `tests/mcp/r25ScriptHug.test.ts` has an explicit 90 s timeout: its three `node` validations took 10 s alone and hit the 30 s default on a loaded CI shard.
