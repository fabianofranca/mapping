# Runner gates re-run npm test once on timeouts — [Não lançado] (épico `epic/runner-flaky-rerun`, PR #3753, MCP unchanged, schema v29)

Fast track #3746. For those who run the delivery workflow (the owner and the agents).

## Alterado

- `scripts/ci/runnerSteps.mjs`: when `npm test` fails only on test timeouts (every failure in the "Failed Tests" section of the Vitest output is `Test timed out` or `Hook timed out`), the gates run the full `npm test` once more. If it passes, the `done` line carries `"flaky": "<test files>"` and `gates-<n>.log` has a `flaky:` line; a second failure, a failure that is not only timeouts, or any other gate failing is a normal `gates` failure. A single file never replaces the full run.
