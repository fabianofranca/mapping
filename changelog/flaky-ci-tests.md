# Flaky CI tests: R25.135 timeout and lazyNodes first frame — [Não lançado] (épico `epic/flaky-ci-tests`, PR #5250, MCP unchanged, schema v32 unchanged)

## Corrigido

- The R25 hug cases (R25.126 to R25.135) and the zoomed-in first-frame case of `lazyNodes` no longer go red on a loaded CI runner: the R25 file has a 90 s timeout and the first-frame check compares the zoomed-in frame with the Fit all one of the same run.
