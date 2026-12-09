# CI test timeout — 2026-12-09 (épico `epic/ci-test-timeout`, PR #4771, MCP unchanged, schema v30 unchanged)

## Alterado

- CI: the `test` job of `ci.yml` has `timeout-minutes: 25` (was 15). On 2026-12-09 the Vitest shard 1 took 10 to 14 minutes in every run of the queue's PRs and three runs were cancelled at 15 minutes with no failing test, which turned the aggregate `check` red (bug #4767). The `ci.yml` header records the measurement; `tests/tooling/ciConfig.test.ts` expects the new value. A stopgap until #4717 balances the shards.
