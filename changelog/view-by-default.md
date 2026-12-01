# View by default — [Não lançado] (épico `epic/view-by-default`, PR #3416, MCP 0.85.1 unchanged, schema v27 unchanged)

## Adicionado

- The editing state (`EditorUi.editing`, `setEditing`, `editBlocked`): UI state like the selection, never saved and not in undo. It is not a store lock: the store accepts every action and the MCP and the agents see no difference. It is born `true` for now, so nothing changes for the person until the View | Edit toggle exists.
- `data-editing="true|false"` on the canvas host, for the tests and the tester.

## Alterado

- With the editing state off (View) the canvas only selects, pans and zooms: no corner, edge, link or arrow handle, no move or resize, no Draw, and double-clicking a waypoint removes nothing. Shift+drag still selects by rectangle and a click selects.
- With it off, Delete and Backspace, the arrow keys (nudge), `Ctrl+G` (Wrap) and `Alt+L` (lock) are not consumed: the event goes on to the browser. Undo and Redo, `Ctrl+C`, `Ctrl+Alt+C`, `Alt+↑`/`↓`, `Shift+1`/`2`, the zoom keys, the tool windows and `Esc` work as in Edit.
- With it off, a pasted or dropped image file is not taken (`dropEffect` `none`): a toast says "Choose Edit to add images."

- In View, Details keeps the annotations, names and Confirm review editable and disables every structural control with the hint "Available in Edit"; the canvas and Tree menu offers only Comment, Cite and Copy, and the Incomplete window has no Fit all to materialization.
- In View the Catalog's Add and the Palette's Add and drag are off ("Choose Edit to add components.").
- The Catalog says **container** instead of screen ("Add to container {name}", "Select or center a container", "The component does not fit in this container.").
