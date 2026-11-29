# Materialized size — [Não lançado] (épico `epic/materialized-size`, PR #3285, MCP 0.78.0, schema v27, unchanged)

## Adicionado

- The layout engine of the materialized size (phase MZ1, nothing wired into the app or the MCP yet): a materialized marking's rectangle is computed from its materialization, tree by tree. `layoutChanged` lays out only the trees whose inputs changed (a value, a child, the parent or slot, the library version, the container's size and density, the root's position or the box of its observation parent) and is idempotent; a fixed axis is its px, a `$field` axis is its numeric field (also through `$switch` and `$if`; an empty field takes the current size, rounded, in component units), a `hug` axis follows the content and a `fill` axis outside a slot takes the room to the far edge of its observation parent, to the image's edge, or the component's `size` on the canvas.
- A materialized marking is never smaller than `max(minSize, the root's minWidth/minHeight, 1 px)` and never larger than the root's `maxWidth`/`maxHeight`; an empty slot lays out like any other, and a lock does not stop the layout.
- The `materialized-size` fixture library (`tests/fixtures/materialized-size/`: `label`, `box`, `bar`, `sized`) that the stage's tests and script use.

## Alterado

- A materialized marking follows its content and its parent (phase MZ2): after every operation (an edit of a value, a child, the parent or slot, the library, the container's size or density) the app's store hook, the MCP batch and the previews lay out the affected trees, in the same undo entry as the operation. `plan_changes`, `propose_changes` and the proposal's `changes` carry the laid-out rectangles, and the Proposed view and the renders of an open proposal draw them. A drag's final operation settles after the layout, so a moved `fill` marking takes its new width before the containment is decided. `arrange_marking` and `fit_marking` are no longer needed to follow a text.
- The `dist/index.html` ceiling rose 16 KiB, from 2867200 to 2883584, by the budget rule; above the limits, `bug` #3299 for the owner to review.
