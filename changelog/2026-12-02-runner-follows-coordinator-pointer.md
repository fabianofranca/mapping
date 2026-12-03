# Runner follows the coordinator's pointer — 2026-12-02 (épico `epic/runner-follows-coordinator-pointer`, PR #3654, MCP unchanged, schema v29 unchanged)

MCP unchanged, schema unchanged.

## Corrigido

- Bug #3579: a runner now reads the `title` of the coordinator id it holds before every notice (`started`, `pr <n>`, `ci green`, the outcome) and follows a trailing `replaced by <id>` pointer, up to 8 hops, as a phase session does since #2704. Before, after a coordinator handoff the runner kept notifying the old id and the notice was lost until the hourly check. `.agents/skills/queue-runner/SKILL.md` gains the rule ("The notice target") and `read-session` in its `### Harness mapping`; `docs/WORKER-PROTOCOL.md` says the same where it describes the runner's notices. Covered by `tests/tooling/runnerNoticeTarget.test.ts` and `tests/tooling/agentHarness.test.ts`.
