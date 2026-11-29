# Materialized size — [Não lançado] (épico `epic/materialized-size`, PR #3285, MCP 0.78.0, schema v27, unchanged)

## Adicionado

- The layout engine of the materialized size (phase MZ1, nothing wired into the app or the MCP yet): a materialized marking's rectangle is computed from its materialization, tree by tree. `layoutChanged` lays out only the trees whose inputs changed (a value, a child, the parent or slot, the library version, the container's size and density, the root's position or the box of its observation parent) and is idempotent; a fixed axis is its px, a `$field` axis is its numeric field (also through `$switch` and `$if`; an empty field takes the current size, rounded, in component units), a `hug` axis follows the content and a `fill` axis outside a slot takes the room to the far edge of its observation parent, to the image's edge, or the component's `size` on the canvas.
- A materialized marking is never smaller than `max(minSize, the root's minWidth/minHeight, 1 px)` and never larger than the root's `maxWidth`/`maxHeight`; an empty slot lays out like any other, and a lock does not stop the layout.
- The `materialized-size` fixture library (`tests/fixtures/materialized-size/`: `label`, `box`, `bar`, `sized`) that the stage's tests and script use.
- Fit to materialization (phase MZ3): the pending item **Size differs from its materialization** (`size-differs`) lists the materialized markings whose width or height (1 px of tolerance, the position not compared) is not what the layout of their tree gives, which is how a project that comes from outside shows up. **Fit to materialization** fixes it from the marking's Details and the canvas menu (only on a marking with the item) and **Fit all to materialization** from the Incomplete window, each in one undo entry, writing an empty `$field` axis with the current size, Main only in a perspective. The item is memoized per tree, so an edit lays out only its tree.
- The example project (`examples/full-example`) is laid out with the server's text measurer and has no `size-differs`; the card's button, which did not belong to a slotless card, is a loose marking under it.

## Alterado

- A materialized marking follows its content and its parent (phase MZ2): after every operation (an edit of a value, a child, the parent or slot, the library, the container's size or density) the app's store hook, the MCP batch and the previews lay out the affected trees, in the same undo entry as the operation. `plan_changes`, `propose_changes` and the proposal's `changes` carry the laid-out rectangles, and the Proposed view and the renders of an open proposal draw them. A drag's final operation settles after the layout, so a moved `fill` marking takes its new width before the containment is decided. `arrange_marking` and `fit_marking` are no longer needed to follow a text.
- The `dist/index.html` ceiling rose 16 KiB, from 2867200 to 2883584, by the budget rule; above the limits, `bug` #3299 for the owner to review.

## Removido

- **Arrange** (phase MZ3): the Details button, the canvas menu item, the `Alt+Shift+A` shortcut and its row in the shortcuts list and in the guide leave the app; the continuous layout does what it did, and Fit to materialization covers a project that comes from outside. The model's `canArrange`, `canFit` and `arrangesByFit` and the `not-arrangeable` error leave with it (`arrange_marking` and `fit_marking` stay in the MCP until the MCP phase).
