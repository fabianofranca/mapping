# Agent build loop fixes — [Não lançado] (épico `epic/agent-build-loop-fixes`, PR #5404, MCP 0.132.0, schema v32)

## Corrigido

- _(each phase adds its item)_

## Alterado

- `revise_proposal` answers compact by default without its three per-change lists (`added`, `changed`, `dropped`): `counts` stays and `omitted` lists each list with its bytes; `detail: "full"` is unchanged. The server instructions send the agent to the guide's "Typical flow" through `read_doc` instead of the whole 627 KB resource, and the workspace's `AGENTS.md` and `screen-builder` skill say to read the guide by section (#5401).
