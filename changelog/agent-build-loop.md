# Agent build loop through the MCP — [Não lançado] (épico `epic/agent-build-loop`, PR #5353, MCP 0.130.0, schema v32)

## Alterado

- **MCP, lean tool schemas (B1, #5324).** Every tool that takes `operations` lists only the op names (`tools/list` from 682,940 to 181,804 bytes), the server validates inline operations like an `operationsFile`, and the new read-only tool `get_operations` gives the shape of each operation on demand. MCP 0.130.0.

## Adicionado

- _(each phase adds its item)_
