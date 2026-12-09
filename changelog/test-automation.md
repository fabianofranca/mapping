# Test automation: shared helpers and top manual scripts as e2e and Vitest tests — [Não lançado] (épico `epic/test-automation`, PR #4622, MCP unchanged, schema v30 unchanged)

## Alterado

- Stage in progress (#4525): shared test helpers and the top manual test scripts turned into e2e and Vitest tests. The entries of each phase are added as the phases land.
- CI: the `e2e` job runs in 2 parallel shards, `e2e-shard (1)` and `e2e-shard (2)` (`npm run test:e2e -- --shard=k/2`, report artifact per shard), behind an `e2e` aggregator that keeps the required check's name and fails unless both shards succeed (phase AT4, #4531). `scripts/ci/ciStatus.mjs` reads the two shards and `scripts/ci/ciRerun.mjs` reruns a run whose shard runner was abandoned; the `ci.yml` header comment records the times (it also settles #3259).
- Test scripts R1 to R37 (stage #4525, AT2, #4529): 6 of the 144 steps the survey listed as covered (R2.7, R20.16, R21.10, R21.11, R37.10 and R37.37) left the tester's round with the `**Automated:**` mark, after each cited test was read in its body; the other 138 stay, each with its reason in the PR table. The Steps column of blocks 1, 5, 6 and 7 of the full round drops with them.
- Test scripts R38 to R95 (phase AT3, #4530): 13 of the 180 steps the survey called covered now carry the `**Automated:**` mark and left the tester's round (R39.15, R40.4, R44.15, R63.6, R64.6, R65.17, R67.11, R69.4, R69.5, R74.1, R78.2, R80.2 and R92.3); the other 167 stay, each with its reason in the PR. The round of these scripts went from 583 to 570 steps.

## Adicionado

- The `**Automated:**` mark (stage #4525, AT1): a step row of `docs/TESTING.md` whose Expected cell starts with it is covered by a test. `round-guide.mjs` skips it in the round guide, `--grupos`, `--faixas` and `cloud.mjs passo`; `--include-automated` keeps every row; `tests/tooling/testingAutomatedMarks.test.ts` fails on a mark that cites a missing file, a file CI does not run or a title the file lacks.
- The Playwright project-folder helper `tests/e2e/projectFolder.ts` (stage #4525, AT5, #4532): `folder.spec.ts`, `detailsFolderIdentity.spec.ts` and `people.spec.ts` use it in place of private picker stubs, and scripts R89, R91 and R93 run as e2e specs (`r89Script.spec.ts`, `r91Script.spec.ts`, `r93Script.spec.ts`, one `test` per step); the steps they assert whole carry the `**Automated:**` mark.
- The canvas pixel probe `tests/e2e/canvasProbe.ts` and the R25 library builder `tests/support/r25Libraries.ts` (stage #4525, AT6, #4533): R25.1 to R25.60 run as tests (`r25Script.spec.ts` for the app steps, `r25Script.test.ts` for the MCP steps; one `test` per step) and 32 of those steps carry the `**Automated:**` mark; `r25Sequence.spec.ts` uses the shared helpers, and its `NotFoundError` read retry ends #3850.
- R25.61 to the end as tests (stage #4525, AT7, #4534): the R25 library builder `tests/support/r25Libraries.ts` builds the libraries of R25.61 to R25.135 as the setup does (`m3-cap`, `m3-fx`, `m3-rot`, `m3-sombras`, `m3-herdada`, `m3-just`, `m3-alinh`, `m3-grade`, `m3-intr`, `m3-let`, `m3-ancora`, `m3-hug` and their variants), `r25Script.spec.ts` and `r25Script.test.ts` gain one test per step, and 67 of those steps carry the `**Automated:**` mark and left the tester's round (block 2 of the full round: 181 to 114 steps); R25.61, R25.83 to R25.86, R25.98, R25.117 to R25.119, R25.132 and R25.135 stay, each with its reason in the PR.

## Corrigido

- The `schemaVersion` of seven test script rows (R39.14, R42.14, R48.12, R49.14, R51.4, R55.14 and R68.10) now reads 30, the current version; `testingGuideSchemaVersion.test.ts` also reads the backticked form.
