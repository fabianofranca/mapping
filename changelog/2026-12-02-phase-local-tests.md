# Targeted local tests in queue phases — 2026-12-02 (épico `epic/phase-local-tests`, PR #3546, MCP unchanged, schema v29 unchanged)

## Alterado

- Queue phases and fixes (item 5 of "For the phase session" in `docs/FLOW.md`) run locally only `npm run lint`, `npm run typecheck`, the tests related to what changed and, for UI, `npm run build` plus the affected e2e specs; the full `npm test` stays in the PR CI, the merge gate. The closing and sync phases keep the full gates. `AGENTS.md` keeps the full gates for work outside the queue phases and points phases and fixes to item 5.
