# Calibrated perf helper — stable growth and render-budget tests on loaded runners — [Não lançado] (épico `epic/calibrated-perf-helper`, PR #4742, MCP 0.118.0 unchanged, schema v30 unchanged)

## Adicionado

## Corrigido

- For those who maintain the growth tests: a short operation (`perspectiveView`, `accessibilityAudit`) is now timed over k fresh versions per sample (a 2 ms minimum sample, the same k at n and 4n), and a case at 6× or more gets up to two more batches (the lowest calibrated ratio counts) before it fails, so a loaded runner no longer turns a linear case red as often. A memory-bound reference load is also measured in the same rounds and logged; its divisor stays 1 until the base ratios are filled in by the calibration phase. The limit stays 6× and a quadratic case still fails (`tests/support/growth.ts`, #4724).
- For those who maintain the performance budgets: the nested render budget (6.5 ms) and the review-label pan and zoom budget (16 ms) now follow the speed of the runner: a deterministic reference load is timed right before each case and its ratio to a base measured on CI loosens the limit by at most 2× (never tightens it), and the review-label case takes the lowest median among 3 batches of 15 rounds. The limits stay 6.5 ms and 16 ms and a real regression of 2× or more still fails. The bases (the runner's reference time and the growth tests' reference ratios per n) come from 6 CI `build` jobs and are now set, so the growth divisor and the runner factor are active (`tests/support/perfReport.ts`, `tests/support/growth.ts`, #4724).
