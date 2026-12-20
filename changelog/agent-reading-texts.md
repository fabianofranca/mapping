# Agent reading texts — [Não lançado] (épico `epic/agent-reading-texts`, PR #5574, MCP 0.135.2, schema v33)

## Adicionado

- (to be filled by the phases)

## Alterado

- P1 (#5534): the compare section of the guide names both image queries (`get_container_file` for a screen with a file, `render_container` for one with none) and says four facts as information (`variantOf` states, the rect in `get_marking`/`list_markings`, an action with no arrow, the `diverges` notices); the server instructions, the `get_container_file` description, its `container-without-file` message, the guide and `docs/MCP.md` point to `render_container` for a screen with no file. New guard test `tests/mcp/agentTexts.test.ts`.
- P2 (#5535): the ten step-order sentences become information (`audit_container`, `open_thread`, `get_code_hints` descriptions; the guide's `plan_changes` bullet, "The flow", "Building a screen", the `notices` mirror and Best practices; the workspace `AGENTS.md` and the `screen-builder` skill), each saying what the resource gives; the `design` key text no longer mentions the removed `library` group and names `skipped`. Guard cases added to `tests/mcp/agentTexts.test.ts`.
- P3 (#5538): the Material 3 library's checkbox notice and `docs/checkbox.md` say the drawing is as wide as the container and 48 high (Compose measures only 24 x 24 with `onClick = null`), and `docs/scaffold.md`'s slot bullet describes the column template instead of fixed boxes (the library stays at version 24); the MCP raised to 0.135.2 (patch); R140 (reading texts) joins the test scripts, in block 8 of the full round, and R136.1 and R136.16 follow the epic (schema 33; 4,097 characters of instructions).

## Corrigido

- The stale texts: the checkbox 48 x 40 notice and doc line, and the Scaffold's "fixed boxes" slot bullet (P3).
