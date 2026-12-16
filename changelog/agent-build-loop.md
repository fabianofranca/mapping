# Agent build loop through the MCP — [Não lançado] (épico `epic/agent-build-loop`, PR #5353, MCP 0.130.0, schema v32)

## Alterado

- **MCP, lean tool schemas (B1, #5324).** Every tool that takes `operations` lists only the op names (`tools/list` from 682,940 to 181,804 bytes), the server validates inline operations like an `operationsFile`, and the new read-only tool `get_operations` gives the shape of each operation on demand. MCP 0.130.0.

- **MCP, errors that say what is right and warnings with their place (D1, #5330).** `unknown-field` lists the `fields` the type accepts; an invalid batch ends with `(accepts: …)`; a layout warning carries the `op` and `node` that caused it; a library `path` written from a root's folder name (`specializations/<package>`) resolves as the batch's input files do, and a `path-not-found` names the `roots` and a `hint`.

## Adicionado

- _(each phase adds its item)_
