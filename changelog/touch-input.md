# Touch devices: canvas gestures and Palette drag with a finger — [Não lançado] (épico `epic/touch-input`, PR #4747, MCP unchanged, schema v30 unchanged)

## Alterado

- Stage in progress (#4733): canvas gestures and Palette drag with a finger on touch devices. The entries of each phase are added as the phases land.

## Adicionado

- With a finger, a drag that starts on the selected marking, container or multi-selection moves it (one undo entry), and a drag anywhere else pans. A small marking's handles, the link handle, the arrow handles and the arrow stroke have finger-sized hit areas; the mouse's are unchanged (T1, #4735).
- With a finger, a long press followed by a drag draws the selection rectangle anywhere, a long press released without moving opens the canvas context menu, and a ring shows when the long press is recognized. A press on a locked marking shows its padlock while the finger is down (T2, #4736).
