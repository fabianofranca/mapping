# dist/index.html growth measured by CI — [Não lançado] (épico `epic/dist-measure-only`, PR #5000, MCP 0.121.0, schema v30)

## Alterado

- CI now measures `dist/index.html` against the PR's base: the `dist/index.html size` step writes the size, the base's size and the growth to the job summary (`scripts/ci/distSize.mjs`) and warns, never fails, above 100 KiB of growth.

## Removido

- The `dist/index.html` ceiling machinery: `scripts/ci/distBudget.mjs`, `scripts/ci/dist-budget.json` and `tests/tooling/distBudget.test.ts`, the ceiling test of `tests/tooling/ciConfig.test.ts`, and the `scripts/ci/distBudget.mjs` risk trigger (`scripts/ci/riskTriggers.mjs`, its test and the trigger list of the `detalhar-backlog` skill).
- An epic that still changes `scripts/ci/dist-budget.json` and brings in `main` gets a modify/delete conflict on it: keep the deletion (`git rm scripts/ci/dist-budget.json`).
