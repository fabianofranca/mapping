# Flaky e2e in CI: catalogDiagnosticsCount and herdadaApp — [Não lançado] (épico `epic/e2e-package-waits`, PR #3823, MCP unchanged, schema v29 unchanged)

## Corrigido

- For those who run the workflow: the e2e specs that apply or open the Material 3 package wait for the package check instead of the default 5 s (`catalogDiagnosticsCount`, `herdadaApp`, `r25Sequence`), and the `#1894` counts wait until they settle.
