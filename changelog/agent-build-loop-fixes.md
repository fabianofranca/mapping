# Agent build loop fixes — [Não lançado] (épico `epic/agent-build-loop-fixes`, PR #5404, MCP 0.132.0, schema v32)

## Corrigido

- `plan_changes`, `propose_changes`, `revise_proposal` and `audit_container` draw the other drawing modes of the design audit for the changed container alone, not for the whole project once per container: a 120-screen plan drops from about 63 s to about 8 s (same machine), with the same `design` answer (A1, #5393).
- _(each phase adds its item)_

## Alterado

- `revise_proposal` answers compact by default without its three per-change lists (`added`, `changed`, `dropped`): `counts` stays and `omitted` lists each list with its bytes; `detail: "full"` is unchanged. The server instructions send the agent to the guide's "Typical flow" through `read_doc` instead of the whole 627 KB resource, and the workspace's `AGENTS.md` and `screen-builder` skill say to read the guide by section (#5401).
