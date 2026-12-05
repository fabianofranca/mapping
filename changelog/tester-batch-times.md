# Tester: cloud.mjs mark refused by the permission classifier, so a round has no time per script — [Não lançado] (épico `epic/tester-batch-times`, PR #4123, MCP unchanged, schema v29 unchanged)

Stage #3995.

## Alterado

- For whoever drives the flow (#3995, TB1): the context hook (`scripts/ci/contextGuard.mjs`, with the new `scripts/ci/testerBatchTimes.mjs`) now writes `<script> start` and `<script> end` to the round's `apoio/tempos.log` around each batch subagent the tester's main session launches (`Agent`/`Task` call with the `consulta.subagente` briefing; the end by `SubagentStop` or the foreground call's `PostToolUse`). `cloud.mjs tempos` reads them with no manual `mark`. `.claude/settings.json`: the `PreToolUse` matcher is `Bash|Agent|Task` and there is a `SubagentStop` group; `scripts/ci/hookSync.mjs` lists the new module. A hook change: a session born on an epic needs `main` merged in first.
