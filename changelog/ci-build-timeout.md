# CI build job timeout raised to 20 minutes — [Não lançado] (épico `epic/ci-build-timeout`, PR #0, MCP unchanged, schema v29 unchanged)

## Alterado

- the `build` job of `ci.yml` now has `timeout-minutes: 20` (was 12), so a green PR no longer waits for an owner-authorized rerun when a slow runner takes more than 12 minutes in the scale and performance tests (bug #4007); the header comment of the timeouts records the new measurement and the owner's decision, and `tests/tooling/ciConfig.test.ts` expects the new value
