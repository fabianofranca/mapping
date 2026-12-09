# Touch devices: canvas gestures and Palette drag with a finger — [Não lançado] (épico `epic/touch-input`, PR #4747, MCP unchanged, schema v30)

## Alterado

- Stage in progress (#4733): canvas gestures and Palette drag with a finger on touch devices. The entries of each phase are added as the phases land.
- T4 (#4738): the Palette drag runs on pointer events for the mouse, the pen and the finger (`src/app/paletteDrag.ts`), in place of HTML5 drag and drop. With a finger, a horizontal swipe on a Palette row picks the component up and a vertical swipe still scrolls the list; the mouse and the pen start after 6 px. The drag chip now follows the pointer as a live element. Esc, a second pointer, a release outside the canvas or a cancel drops the drag with nothing written.
