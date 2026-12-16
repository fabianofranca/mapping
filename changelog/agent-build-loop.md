# Agent build loop through the MCP — [Não lançado] (épico `epic/agent-build-loop`, PR #5353, MCP 0.130.0, schema v32)

## Alterado

- **MCP, lean tool schemas (B1, #5324).** Every tool that takes `operations` lists only the op names (`tools/list` from 682,940 to 181,804 bytes), the server validates inline operations like an `operationsFile`, and the new read-only tool `get_operations` gives the shape of each operation on demand. MCP 0.130.0.

## Adicionado

- _(each phase adds its item)_

## Corrigido

- **MCP, `revise_proposal` over a proposal that brings a library (A1, #5329).** It reads the package's components, fonts and images from the proposal folder, as `render_container` over the proposal does, so a `create_tree` of a package type, an `update_tree` on a proposed root and a `create_marking` `inside` a proposed instance are valid, and its text is measured with the package fonts. It no longer fails with `has no component`, `is not a component instance` or `invalid-parent`.
