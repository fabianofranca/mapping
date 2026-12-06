# Tester dispatch allowed — [Não lançado] (épico `epic/tester-dispatch-allow`, PR #4456, MCP unchanged, schema v30 unchanged)

## Corrigido

- `.claude/settings.json` now allows the coordinator's `gh api -X POST …/actions/workflows/tester-api.yml/dispatches` (this repository, this workflow only), so the Auto mode classifier no longer denies the tester dispatch of rule R23 and the tester stops falling back to a subscription session (bug #4454).
