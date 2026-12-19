# Layer markers on the canvas — [Não lançado] (épico `epic/layer-markers`, PR #5475, MCP 0.135.0, schema v33)

## Adicionado

- **LM1 — formats:** schema v33 (optional `icon` on a free layer), specialization `formatVersion` 44 (`icon` on a layer, a name of the specialization's own set), proposal `formatVersion` 22 (the layer `icon` field), the `setLayerIcon` store action, the `layer-icon-on-spec` invariant and the `icon-cleared` repair, the `tests/fixtures/layer-markers/` library and MCP 0.135.0 (provisional).
- **LM2 — MCP:** `create_layer` and `update_layer` take `icon` (`{ spec, name }`, `{ pack, name }`, `null` clears), the error `unknown-icon` (and `spec-layer` on a specialization layer), and the layers of `get_project` carry the effective `icon`; the guide, `docs/MCP.md` and the `spec-author` skill explain the marker.
- **LM3 — Details:** the layer's icon replaces the dot in the Details layer header, in the layer color (`LayerIcon`, monochrome; the dot stays without an icon or with a dangling reference), and a free layer's ⋮ gains **Icon…** between **Color…** and **Comment** (`LayerIconPicker`: search, one section per applied specialization's set and project pack, **None**, arrows and Enter; one undo entry).

## Alterado

- **LM4 — "Show on canvas":** the eye's panel is now **Elements** (Containers and images, Markings, Arrows, Comments, Notices), **Drawings** and **Layer markers** (one row per layer with a resolved icon, with its icon; the group only shows with at least one). Everything unchecked leaves an empty canvas and each item brings back only its part; the selected and the hovered marking keep their outline and name. The state is `mapping.viewShow` version 3 (`containers`, `markings`, `arrows`, `comments`, `notices`, `hiddenDrawings`, `hiddenMarkers`): a version 2 copy is read once (`containers = containers || images`, `markings = outline || names`) and the pins now start checked. The bubble (Conversations) button left the canvas bar and the narrow bar's ⋯; Comment, Comment here and New thread check **Comments**.
