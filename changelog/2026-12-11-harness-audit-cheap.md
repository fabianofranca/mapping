# Harness audit, cheap part — 2026-12-11 (épico `epic/harness-audit-cheap`, PR #5082, MCP unchanged, schema v30 unchanged)

For those who run the delivery workflow (the owner and the agents).

## Alterado

- The screen and discovery benches (`scripts/testing/*/bench.mjs`) write the token `usage` next to `costUsd` in each run's `run.json`, and their `claude -p` templates pin `claude-sonnet-5-5` and `claude-opus-5-5` instead of the `sonnet` and `opus` aliases, so a model release cannot change a baseline between runs (#5075, from #4633).
- The tester canary prompt (`.github/workflows/tester-api.yml`) states that the run is stopped, with no warning, at the budget, 500 turns or 80 minutes.
- "Model use" in `docs/PROCESS.md`: a subagent pays off for sizeable or independent work; what the coordinator can finish in a handful of tool calls (a small change, the PR text) it does itself. The "size is not an exception" rule is gone.
