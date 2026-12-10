# CI files on main reach the epic — [Não lançado] (épico `epic/ci-files-main-sync`, PR #4939, MCP unchanged, schema v30 unchanged)

## Alterado

- `scripts/ci/hookSync.mjs` also lists `CI_FILES` (`.github/workflows/ci.yml`, `tests/support/durations.json` and the support files the vitest configs load, `vite.config.ts`, `vitest.scale.config.ts`, `package.json`): a change of CI or test infrastructure on `main` since the merge base prints `bring main: <files>` like a hook change, so the coordinator creates the `SM<k>` before the next session (#4926).
- `docs/FLOW.md` ("Reading CI", "Main before a session") and `implementar-fila/SKILL.md`: a timeout or perf-budget red compares the epic with `main` (the failing test file, `ci.yml`, `tests/support/`) before a rerun, a `durations.json` rebalance or a new limit; if `main` changed them, `main` comes in first.
