# Drawing view — [Não lançado] (épico `epic/drawing-view`, PR #4392, MCP unchanged, schema v30 unchanged)

## Adicionado

- The person's view of the drawing mode (VM1, #4362): the state, its per-copy persistence in this browser, the History carry, and what the canvas, the previews, the container background swatch and **Export image…** draw. UI state only: `mapping.json`, undo and the MCP renders are unchanged. The picker comes in a later phase.
- The **Drawing: <value> ▾** button in the main bar, right after Redo (VM2, #4363): it picks, only for this person and in this browser, the drawing mode of each token axis the canvas shows, with a popover (your view, the project's default tag, the pin of the selected container and "Use the project's default"). It shows when a declared axis has 2 or more entries. **Alt+M** moves to the next entry (**Alt+Shift+M** to the previous) and shows a toast; the shortcut has a row in Help › Shortcuts. Nothing is written to `mapping.json` and nothing enters undo.
- The Catalog's **Mode** menu per axis (VM3, #4364): a library that declares `axes` (not only `modes`) gets one list per axis of 2 or more entries in the Gallery's heading, in place of the Light/Dark toggle; it starts from the person's own view of the drawing mode (else the project's default) and never changes it, and the Gallery and the Playground redraw with the chosen selection. The test script R98 ("Drawing mode as your own view") checks the whole stage, and the Mode steps of R10 and R69 read the new menu.

## Alterado

- Settings › Drawing mode now says it edits the project's default (what the agent renders and audits and what everyone sees until they pick their own view), and changing an axis there makes the person's own view of that axis follow the project again (VM2, #4363).
