# Layers in Details — [Não lançado] (épico `epic/layers-in-details`, PR #3487, MCP 0.88.0, schema v29)

## Alterado

- A free layer exists only while it has annotations: it is created together with its first annotation and goes away with its last one, in the same save and the same undo entry (one undo brings both back). Deleting a marking, a container or a page, converting a specialization to free layers or applying a proposal also removes the free layers they leave without annotations. Specialization layers do not change.
- A new project has no free layer: the app's new project and `create_project` are born with only the Notes layer (with `notes: false`, with no layer at all). A project may have no layer, so removing the only specialization with "Delete data" is no longer blocked.
