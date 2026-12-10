# Tester workflow name — 2026-12-09 (épico `epic/tester-workflow-name`, PR #4741, MCP unchanged, schema v30 unchanged)

## Alterado

- `.github/workflows/tester-api.yml` is now named `Tester` (was `Tester API canary`), so the Actions tab lists it as **Tester**, the `testador=actions` path of the queue (#4734). The file name and the `Tester API run — …` comment prefix stay.
- The same workflow gets `run-name: 'Tester · ${{ inputs.branch }}'`, so each run in the Actions tab shows which epic it tests (every run is dispatched from `main`, so the list showed only the latest `main` commit; owner decision on #4734).
