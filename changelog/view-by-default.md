# View by default — [Não lançado] (épico `epic/view-by-default`, PR #3416, MCP 0.85.1 unchanged, schema v27 unchanged)

## Adicionado

- The editing state (`EditorUi.editing`, `setEditing`, `editBlocked`): UI state like the selection, never saved and not in undo. It is not a store lock: the store accepts every action and the MCP and the agents see no difference. It is born `false`: every project opens in View.
- `data-editing="true|false"` on the canvas host, for the tests and the tester.
- The eye in the canvas bar opens the canvas filter: Elements (Containers, Images, Outline, Names, Arrows) and Drawings, one checkbox per specialization that draws. The eye gets an accent dot while anything is unchecked.

- **View | Edit** in the main bar: every project opens in View, and **Edit** (not remembered between openings) brings back Navigate/Draw, Add images and New container and every gesture. Edit is disabled with a tooltip while the project is read-only or a review is open, and opening a review sets View. Below 1199 px the two segments show only their icons, with tooltips. The empty canvas in View says "No images yet. Choose Edit to add photos."
- The tester's helper `edit(page)` and `edição: sim|não` in `state`.
- Test scripts: the convention that a project opens in View (`docs/TESTING.md`, section 8), the new script R62 (View and Edit, 16 steps, in block 8), and R0, R1.20 to R1.20c, R9.12a, R12.22, the section 5 map and appendix A rewritten for View | Edit and the filter.

## Alterado

- With the editing state off (View) the canvas only selects, pans and zooms: no corner, edge, link or arrow handle, no move or resize, no Draw, and double-clicking a waypoint removes nothing. Shift+drag still selects by rectangle and a click selects.
- With it off, Delete and Backspace, the arrow keys (nudge), `Ctrl+G` (Wrap) and `Alt+L` (lock) are not consumed: the event goes on to the browser. Undo and Redo, `Ctrl+C`, `Ctrl+Alt+C`, `Alt+↑`/`↓`, `Shift+1`/`2`, the zoom keys, the tool windows and `Esc` work as in Edit.
- With it off, a pasted or dropped image file is not taken (`dropEffect` `none`): a toast says "Choose Edit to add images."

- In View, Details keeps the annotations, names and Confirm review editable and disables every structural control with the hint "Available in Edit"; the canvas and Tree menu offers only Comment, Cite and Copy, and the Incomplete window has no Fit all to materialization.
- In View the Catalog's Add and the Palette's Add and drag are off ("Choose Edit to add components.").
- The Catalog says **container** instead of screen ("Add to container {name}", "Select or center a container", "The component does not fit in this container.").
- The canvas filter applies identically in View and in Edit. A selected marking and the one under the mouse keep their border with Outline off. Selection and rectangle selection ignore the filter, except for arrows: a hidden arrow is not reached.
- The filter's saved format is now version 2 (per project copy, in this browser); the choices saved by the old View mode are discarded once.
- Arrows on the canvas are decided only by the filter's Arrows item, in View and in Edit.

## Removido

- The View mode (the eye toggle, `Alt+H`, the status bar notice): `Alt+H` is free.
- **Show arrows** in Settings (the filter's Arrows replaces it).
