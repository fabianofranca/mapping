# Tester dispatch form — [Não lançado] (épico `epic/tester-dispatch-form`, PR #4906, MCP unchanged, schema v30 unchanged)

## Alterado

- `docs/FLOW.md` ("Tester on Actions", item 1) and `implementar-fila/SKILL.md` now give the dispatch form the Auto mode lets through: the message written with the Write tool to an absolute scratchpad path, the `gh api -X POST …/tester-api.yml/dispatches` call alone in one Bash call (literal values, no compound call), never through a subagent, and the owner asked only when that form is denied (#4904).
- The example's `budget_usd` and the "caps at" sentence say US$ 15 (the panel's rule sets the value), no longer the stale 10.
- `tests/tooling/testerApi.test.ts` checks that the dispatch prefix in the doc equals the rule in `.claude/settings.json`.
