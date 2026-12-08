# Test automation: shared helpers and top manual scripts as e2e and Vitest tests — [Não lançado] (épico `epic/test-automation`, PR #4622, MCP unchanged, schema v30 unchanged)

## Alterado

- Stage in progress (#4525): shared test helpers and the top manual test scripts turned into e2e and Vitest tests. The entries of each phase are added as the phases land.
- CI: the `e2e` job runs in 2 parallel shards, `e2e-shard (1)` and `e2e-shard (2)` (`npm run test:e2e -- --shard=k/2`, report artifact per shard), behind an `e2e` aggregator that keeps the required check's name and fails unless both shards succeed (phase AT4, #4531). `scripts/ci/ciStatus.mjs` reads the two shards and `scripts/ci/ciRerun.mjs` reruns a run whose shard runner was abandoned; the `ci.yml` header comment records the times (it also settles #3259).
