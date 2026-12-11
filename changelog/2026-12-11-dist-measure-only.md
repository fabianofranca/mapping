# dist/index.html growth measured by CI — 2026-12-11 (épico `epic/dist-measure-only`, PR #5000, MCP unchanged, schema v30 unchanged)

## Alterado

- CI now measures `dist/index.html` against the PR's base (#5003, #5004): the `dist/index.html size` step of `ci.yml` builds the base in a detached worktree, writes the size, the base's size and the growth to the job summary and warns, never fails, above 100 KiB of growth. A base that cannot be built is reported as "not measured". The measuring lives in `scripts/ci/distSize.mjs` (`tests/tooling/distSize.test.ts`, `tests/tooling/ciConfig.test.ts`).
- Process text (#5012): the skills (`implementar-fila`, `detalhar-backlog`), `docs/FLOW.md`, `docs/PROCESS.md` and the README no longer tell a session to raise a `dist/index.html` ceiling, to file a ceiling `bug` or to record a raise on the pinned roadmap; the size step only measures. The transitions of stages #1614 and #1802 and the old owner-authorization letters left with it.

## Removido

- The `dist/index.html` ceiling machinery: `scripts/ci/distBudget.mjs`, `scripts/ci/dist-budget.json` and `tests/tooling/distBudget.test.ts`, the ceiling test of `tests/tooling/ciConfig.test.ts`, and the `scripts/ci/distBudget.mjs` risk trigger (`scripts/ci/riskTriggers.mjs`, its test and the trigger list of the `detalhar-backlog` skill).
- The ceiling's text in the queue tooling tests and the Portuguese allowlist entries that only served it.
- An epic that still changes `scripts/ci/dist-budget.json` and brings in `main` gets a modify/delete conflict on it: keep the deletion (`git rm scripts/ci/dist-budget.json`).

## Adicionado

- `scripts/ci/distSize.mjs`: reports the size of `dist/index.html`, the base's and the growth as Markdown for the job summary, plus a `::warning` line above 100 KiB of growth; exit 0 on every valid call.
- `tests/tooling/distCeilingGone.test.ts`: guards the names of the removed ceiling machinery (script, data file, risk trigger, skill and doc wording) against coming back.
- The `dist/index.html size` step has `continue-on-error: true` and `timeout-minutes: 8` (found by the epic's code review), so it cannot turn `check` red by itself; `ciConfig.test.ts` checks both. The `deploy.yml` header no longer lists a "size budget" among the checks.
