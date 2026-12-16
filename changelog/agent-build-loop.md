# Agent build loop through the MCP — [Não lançado] (épico `epic/agent-build-loop`, PR #5353, MCP 0.130.0, schema v32)

## Alterado

- **MCP, lean tool schemas (B1, #5324).** Every tool that takes `operations` lists only the op names (`tools/list` from 682,940 to 181,804 bytes), the server validates inline operations like an `operationsFile`, and the new read-only tool `get_operations` gives the shape of each operation on demand. MCP 0.130.0.
- **MCP, compact batch answers (B2, #5325).** `plan_changes`, `propose_changes` and `revise_proposal` answer compact by default: no `created` and no notice list, with the new `aliases` (each `as` → its reference, `op` and `node`), `notices` as `{ new: <count> }` and `omitted` (each part left out and its bytes); `detail: "full"` gives the whole report plus `aliases`. The 24-screen flow's `plan_changes` goes from 89,091 to 18,552 bytes. The cloud tester's stdio client asks for `full` unless a call says otherwise, and the screen benchmark counts containers from `aliases` and `changes`.

## Adicionado

- _(each phase adds its item)_
