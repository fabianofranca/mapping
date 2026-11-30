# Cloud tester delivers without asking the owner — [Não lançado] (épico `epic/tester-gh-api`, PR #3363, MCP unchanged, schema v27 unchanged)

## Alterado

- The cloud tester's prompt (`docs/TESTING-NUVEM.md`) says GitHub is reached only through `gh api` (REST) and that posting the report and the captures that way is part of its job, because the GitHub MCP is retired in cloud sessions (#3360).
- The tester notifies only the coordinator id at the end of its own message and, when the `send_message` is denied or no coordinator is reachable, finishes without asking the owner: the posted report is the delivery (#3360).
- The tester restores `mappings-workspace/AGENTS.md` at the start of the round, since the `mapping` MCP server rewrites its managed block, and never treats that as pending work (#3360).
