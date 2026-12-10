# Touch devices: canvas gestures and Palette drag with a finger — [Não lançado] (épico `epic/touch-input`, PR #4747, MCP unchanged, schema v30 unchanged)

## Alterado

- Stage in progress (#4733): canvas gestures and Palette drag with a finger on touch devices. The entries of each phase are added as the phases land.
- T4 (#4738): the Palette drag runs on pointer events for the mouse, the pen and the finger (`src/app/paletteDrag.ts`), in place of HTML5 drag and drop. With a finger, a horizontal swipe on a Palette row picks the component up and a vertical swipe still scrolls the list; the mouse and the pen start after 6 px. The drag chip now follows the pointer as a live element. Esc, a second pointer, a release outside the canvas or a cancel drops the drag with nothing written.

- T6 (#4740): the test script R113 ("Touch screen: canvas gestures and the Palette drag", 16 steps, in block 2 of the full round) and the cloud tester's touch helpers `touchTap`, `touchHold`, `touchDrag` and `touchPinch` in `scripts/testing/cloud.mjs` (CDP `Input.dispatchTouchEvent` on the app page; `touchHold` waits past the 500 ms long press). The range of the full round is now R0 to R113. No product code changed.

## Adicionado

- With a finger, the tool window dividers (the side ones and the Details/Conversation splitter) resize the windows: they take no browser touch gestures and their hit area is 16 px under a coarse pointer (the mouse keeps 8 px). The Help lists the touch alternatives (long press and drag, double tap, tap with two or more selected) and a new Context menu row. The docs name the Windows touch screen with Chrome or Edge as a supported device (T5, #4739).

- With a finger, a drag that starts on the selected marking, container or multi-selection moves it (one undo entry), and a drag anywhere else pans. A small marking's handles, the link handle, the arrow handles and the arrow stroke have finger-sized hit areas; the mouse's are unchanged (T1, #4735).
- With a finger, a long press followed by a drag draws the selection rectangle anywhere, a long press released without moving opens the canvas context menu, and a ring shows when the long press is recognized. A press on a locked marking shows its padlock while the finger is down (T2, #4736).
- With a finger, once two or more items are selected a tap adds the first item under it or removes it if selected, and a tap on empty space clears the selection; a tap on the primary's handle keeps it. Two quick taps are a double tap and do what the double click does (T3, #4737).
- With a finger, a small marking keeps a move area at its center: a midpoint handle whose reach would cover the center is left out (the corners keep their finger-sized reach; the mouse and the pen are unchanged), so a drag from the center of a 72 × 24 px marking moves it instead of resizing it. The R113 script steps R113.4, R113.5 and R113.11 and the setup of R113.13 were corrected, and `scripts/testing/cloud-up.sh` marks the environment start after `npm ci` (CL1, #4794).
- With a finger, a small marking keeps its move area at the center for real: inside the rectangle a handle now reaches at most half of the way to the center (a press outside it keeps the full finger reach), so a drag from the center of a 21.6 × 7.3 px marking (Fit all at 1280 × 720) moves it instead of resizing it and dropping it out of its container; the first attempt only dropped the midpoint handles, and the corners still covered the center. R113.1 now runs Fit all after the window size is set and its `jq` check is fixed (CL2, #4857).
