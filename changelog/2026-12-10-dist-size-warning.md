# The dist/index.html size never fails CI — 2026-12-10 (épico `epic/dist-size-warning`, PR #4985, MCP unchanged, schema v30 unchanged)

## Alterado

- The step "Tamanho do dist/index.html" of `.github/workflows/ci.yml` writes a `::warning` instead of an `::error` with `exit 1` when `dist/index.html` is above the ceiling, and also when `scripts/ci/dist-budget.json` is missing or invalid; the job summary stays. The step never fails the job (#4975, first part of #4973).
- `tests/tooling/ciConfig.test.ts` expects exit 0 and the warning in those cases.
- The process text about raising the ceiling and filing ceiling `bug`s stays for #4973, which removes it with the rest of the machinery.
