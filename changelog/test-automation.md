# Test automation: shared helpers and top manual scripts as e2e and Vitest tests — [Não lançado] (épico `epic/test-automation`, PR #4622, MCP unchanged, schema v30 unchanged)

## Alterado

- Stage in progress (#4525): shared test helpers and the top manual test scripts turned into e2e and Vitest tests. The entries of each phase are added as the phases land.

## Adicionado

- The `**Automated:**` mark (stage #4525, AT1): a step row of `docs/TESTING.md` whose Expected cell starts with it is covered by a test. `round-guide.mjs` skips it in the round guide, `--grupos`, `--faixas` and `cloud.mjs passo`; `--include-automated` keeps every row; `tests/tooling/testingAutomatedMarks.test.ts` fails on a mark that cites a missing file, a file CI does not run or a title the file lacks.

## Corrigido

- The `schemaVersion` of seven test script rows (R39.14, R42.14, R48.12, R49.14, R51.4, R55.14 and R68.10) now reads 30, the current version; `testingGuideSchemaVersion.test.ts` also reads the backticked form.
