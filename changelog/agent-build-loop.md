# Agent build loop through the MCP — [Não lançado] (épico `epic/agent-build-loop`, PR #5353, MCP 0.130.0, schema v32)

## Alterado

- **MCP, lean tool schemas (B1, #5324).** Every tool that takes `operations` lists only the op names (`tools/list` from 682,940 to 181,804 bytes), the server validates inline operations like an `operationsFile`, and the new read-only tool `get_operations` gives the shape of each operation on demand. MCP 0.130.0.

- **MCP, errors that say what is right and warnings with their place (D1, #5330).** `unknown-field` lists the `fields` the type accepts; an invalid batch ends with `(accepts: …)`; a layout warning carries the `op` and `node` that caused it; a library `path` written from a root's folder name (`specializations/<package>`) resolves as the batch's input files do, and a `path-not-found` names the `roots` and a `hint`.

## Adicionado

- **MCP, `arrange_containers` (E2, #5336).** A new batch operation lays the containers of a page out in a grid with one call: `arrange_containers { containers, columns, gap?, origin?, page? }` puts them row by row in the order the agent gives, each cell as wide as the widest of its column and as tall as the tallest of its row, with `gap` between cells (default 200) and `origin` as the top-left. The arrows keep their ends; a repeated container, one of another page or a locked one is refused, and nothing moves unless the agent asks.
- **MCP, the flow as data and as an image (E1, #5335).** `get_flow({ project, page? })` answers, per page, the screens and the arrows between them (`nodes` and `edges`, each end with its marking and container), and `render_page({ project, page, zoom?, drawingMode?, labels? })` draws the page as one image: every container at its canvas place, every arrow of the page and the container names, with the largest side at 2,048 px by default. Both read the project, a batch or an open proposal. The pure graph is `flowGraph` in `src/model/flowGraph.ts`.
- **The project's own pieces and a reading chapter in the design guide** (F1, #5338): the agent guide and the `screen-builder` skill offer a third resource when the library lacks a piece, a small library of the project's own pieces applied in the same batch, with a worked example (a gradient banner with a trend line and a bar chart) that a test extracts from the guide and validates, and the `$tokenNamed` way for a piece to follow the applied library's colors and drawing mode, with its limits. `mapping-docs://DESIGN-GUIDE.md` ends with a reading chapter, "Beyond correctness" (visual identity, emphasis, data visualization and journeys across screens), with no rule ids: the guide still has twelve topics, 53 rules and eight `must`.

## Corrigido

- **MCP, `revise_proposal` over a proposal that brings a library (A1, #5329).** It reads the package's components, fonts and images from the proposal folder, as `render_container` over the proposal does, so a `create_tree` of a package type, an `update_tree` on a proposed root and a `create_marking` `inside` a proposed instance are valid, and its text is measured with the package fonts. It no longer fails with `has no component`, `is not a component instance` or `invalid-parent`.
