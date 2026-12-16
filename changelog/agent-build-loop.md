# Agent build loop through the MCP — [Não lançado] (épico `epic/agent-build-loop`, PR #5353, MCP 0.130.0, schema v32)

## Alterado

- **MCP, lean tool schemas (B1, #5324).** Every tool that takes `operations` lists only the op names (`tools/list` from 682,940 to 181,804 bytes), the server validates inline operations like an `operationsFile`, and the new read-only tool `get_operations` gives the shape of each operation on demand. MCP 0.130.0.

## Adicionado

- **MCP, the flow as data and as an image (E1, #5335).** `get_flow({ project, page? })` answers, per page, the screens and the arrows between them (`nodes` and `edges`, each end with its marking and container), and `render_page({ project, page, zoom?, drawingMode?, labels? })` draws the page as one image: every container at its canvas place, every arrow of the page and the container names, with the largest side at 2,048 px by default. Both read the project, a batch or an open proposal. The pure graph is `flowGraph` in `src/model/flowGraph.ts`.
