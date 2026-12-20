# Agent reading texts — [Não lançado] (épico `epic/agent-reading-texts`, PR #5574, MCP 0.135.2, schema v33)

## Adicionado

- (to be filled by the phases)

## Alterado

- P1 (#5534): the compare section of the guide names both image queries (`get_container_file` for a screen with a file, `render_container` for one with none) and says four facts as information (`variantOf` states, the rect in `get_marking`/`list_markings`, an action with no arrow, the `diverges` notices); the server instructions, the `get_container_file` description, its `container-without-file` message, the guide and `docs/MCP.md` point to `render_container` for a screen with no file. New guard test `tests/mcp/agentTexts.test.ts`.
- P2 (#5535): the ten step-order sentences become information (`audit_container`, `open_thread`, `get_code_hints` descriptions; the guide's `plan_changes` bullet, "The flow", "Building a screen", the `notices` mirror and Best practices; the workspace `AGENTS.md` and the `screen-builder` skill), each saying what the resource gives; the `design` key text no longer mentions the removed `library` group and names `skipped`. Guard cases added to `tests/mcp/agentTexts.test.ts`.
