# Layers in Details — [Não lançado] (épico `epic/layers-in-details`, PR #3487, MCP 0.88.0, schema v29)

## Alterado

- A free layer exists only while it has annotations: it is created together with its first annotation and goes away with its last one, in the same save and the same undo entry (one undo brings both back). Deleting a marking, a container or a page, converting a specialization to free layers or applying a proposal also removes the free layers they leave without annotations. Specialization layers do not change.
- A new project has no free layer: the app's new project and `create_project` are born with only the Notes layer (with `notes: false`, with no layer at all). A project may have no layer, so removing the only specialization with "Delete data" is no longer blocked.
- Opening a project from before schema v29 migrates it: the free layers no annotation uses are removed (a specialization layer stays, empty or not), and the original goes to `backups/` as in every migration. A conversation anchored on a removed layer stays listed as an orphan.
- The example project and the interactive guide are at schema v29: in the guide, a perspective only filters the container tabs and the layer chips are a legend (name, color and origin, no click).
- MCP: a free layer created by a batch needs an annotation in the same batch, or it is not created (warning `layer-without-annotation`); one whose last annotation the batch deletes is removed with it and the proposal shows the removal. `move_layer` is accepted and changes nothing (the order follows the creation order), and `create_project.firstLayerName` is accepted and ignored with an `ignored-argument` warning.
- Details shows a card only for the layers a marking or arrow uses. The "+" in the Annotations header opens a menu with every layer grouped by origin ("Free", then each specialization), with "has N" on the ones already used, and **New layer…** creates a free layer and its annotation in one step (one undo). A marking with no annotation shows "No annotation." and **Add annotation…**. A free layer's card has a ⋮ (Rename, Color…, Comment); a specialization layer's card has none. A layer's citation chip opens its card.
- The Details of a materialized marking open on the annotations: the Marking and Anchor sections come below and start collapsed. The Container and Belongs to rows leave the Marking section.
- The test guide (`docs/TESTING.md`) follows the stage: the new script R73 (Layers in Details, 14 steps, in block 8 of the full round) and the steps of R1, R3, R5, R9, R11, R12, R17, R18, R19, R23, R29, R49 and R64, section 5 and appendix A that named the Layers window, layer visibility, "Markings without annotations" or the per-layer "+" were rewritten.

## Corrigido

- The "New layer…" popover opened from the **+** of Details stays inside the window: a popover is measured from the window edge and placed again when its content changes size, so **Create** and the color palette are always visible and clickable, with Details docked on the right and at 900 × 720.
- The **Vertical alignment** control of a Row no longer gives Details a horizontal bar at 900 × 720: an option wider than the panel shrinks with an ellipsis and keeps its full text as a tooltip (the title).
- The empty texts of the List, Incomplete and the arrow links no longer say "in the visible layers" (layer visibility left with this stage).
- The title of the events step of the interactive guide is translated in pt-BR.

## Removido

- A perspective no longer hides layers: `perspectives[].hiddenLayers` leaves the format (schema v29), the `perspective-layer-missing` validation and its repair leave, **New perspective** has no Layers list, and `get_project` and `get_perspective` no longer return `hiddenLayers`. Which layers show is the interface's, the same in every perspective.
- The **Layers** window leaves: its strip button, `Ctrl+Shift+2`, `Ctrl+L` and the Help row go with it, and the left column holds only the Tree. Renaming, coloring and commenting a free layer are in the ⋮ of its Details card; the layer order can no longer be edited (it follows the creation order) and **Delete layer** leaves (a free layer goes away with its last annotation).
- Layer visibility leaves: nothing hides a layer any more. The List has no layer checkboxes, Notices and Incomplete have no "Only visible layers", Details has no "All layers are hidden." notice, the annotation editors have no "Show layer" buttons, and the review has no "change(s) in a hidden layer" notice. Every count and list covers every layer.
- **Markings without annotations** (show, dim, hide) leaves: the canvas draws every marking normally. The List's "Show markings without annotations" checkbox stays.
