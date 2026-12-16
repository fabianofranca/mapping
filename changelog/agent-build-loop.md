# Agent build loop through the MCP — [Não lançado] (épico `epic/agent-build-loop`, PR #5353, MCP 0.130.0, schema v32)

## Alterado

- **MCP, lean tool schemas (B1, #5324).** Every tool that takes `operations` lists only the op names (`tools/list` from 682,940 to 181,804 bytes), the server validates inline operations like an `operationsFile`, and the new read-only tool `get_operations` gives the shape of each operation on demand. MCP 0.130.0.

- **MCP, errors that say what is right and warnings with their place (D1, #5330).** `unknown-field` lists the `fields` the type accepts; an invalid batch ends with `(accepts: …)`; a layout warning carries the `op` and `node` that caused it; a library `path` written from a root's folder name (`specializations/<package>`) resolves as the batch's input files do, and a `path-not-found` names the `roots` and a `hint`.

- **MCP, the `design` key of a batch says where a finding comes from (D2, #5331).** An item about a marking the batch created carries its `op` (and its `node`, in a `create_tree`) beside the reference, equal findings (same check, rule and message) of a container are one item with every marking in `markings` and a `count` (`more` now counts items, `must`, `should` and `checks` still count every finding), and a batch with invalid operations still answers `design`, over the containers the operations that succeeded changed, with `partial: true` and a hint.

- **Design audit, the library's own findings apart (D3, #5332).** A finding an instance shares with its type's default drawing is reported once per type in a `library` group (`audit_container`'s `library.entries`, the batch's `design.library`, the review's Design group and the container's Design section, collapsed as "From the library"), with its severity, and no longer once per screen; the text sizes only the default drawing brings are not counted by `typography.max-sizes`; and `color.non-text-contrast` no longer judges the border or fill of a control with a text label (WCAG 1.4.11).

## Adicionado

- **MCP, the flow as data and as an image (E1, #5335).** `get_flow({ project, page? })` answers, per page, the screens and the arrows between them (`nodes` and `edges`, each end with its marking and container), and `render_page({ project, page, zoom?, drawingMode?, labels? })` draws the page as one image: every container at its canvas place, every arrow of the page and the container names, with the largest side at 2,048 px by default. Both read the project, a batch or an open proposal. The pure graph is `flowGraph` in `src/model/flowGraph.ts`.
- **The project's own pieces and a reading chapter in the design guide** (F1, #5338): the agent guide and the `screen-builder` skill offer a third resource when the library lacks a piece, a small library of the project's own pieces applied in the same batch, with a worked example (a gradient banner with a trend line and a bar chart) that a test extracts from the guide and validates, and the `$tokenNamed` way for a piece to follow the applied library's colors and drawing mode, with its limits. `mapping-docs://DESIGN-GUIDE.md` ends with a reading chapter, "Beyond correctness" (visual identity, emphasis, data visualization and journeys across screens), with no rule ids: the guide still has twelve topics, 53 rules and eight `must`.

## Corrigido

- **MCP, `revise_proposal` over a proposal that brings a library (A1, #5329).** It reads the package's components, fonts and images from the proposal folder, as `render_container` over the proposal does, so a `create_tree` of a package type, an `update_tree` on a proposed root and a `create_marking` `inside` a proposed instance are valid, and its text is measured with the package fonts. It no longer fails with `has no component`, `is not a component instance` or `invalid-parent`.
