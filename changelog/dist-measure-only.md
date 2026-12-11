# dist/index.html growth measured by CI — [Não lançado] (épico `epic/dist-measure-only`, PR #5000, MCP 0.121.0, schema v30)

## Alterado

- CI now measures `dist/index.html` against the PR's base: the `dist/index.html size` step writes the size, the base's size and the growth to the job summary (`scripts/ci/distSize.mjs`) and warns, never fails, above 100 KiB of growth.
- Process text: the skills (`implementar-fila`, `detalhar-backlog`), `docs/FLOW.md` and `docs/PROCESS.md` no longer tell a session to raise a `dist/index.html` ceiling, to file a ceiling `bug` or to record a raise on the pinned roadmap; the size step only measures. The transitions of stages #1614 and #1802 and the old owner-authorization letters left with it, and `tests/tooling/distCeilingGone.test.ts` guards the machinery's names.

## Removido

- The `dist/index.html` ceiling machinery: `scripts/ci/distBudget.mjs`, `scripts/ci/dist-budget.json` and `tests/tooling/distBudget.test.ts`, the ceiling test of `tests/tooling/ciConfig.test.ts`, and the `scripts/ci/distBudget.mjs` risk trigger (`scripts/ci/riskTriggers.mjs`, its test and the trigger list of the `detalhar-backlog` skill).
- An epic that still changes `scripts/ci/dist-budget.json` and brings in `main` gets a modify/delete conflict on it: keep the deletion (`git rm scripts/ci/dist-budget.json`).
