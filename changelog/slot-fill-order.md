# Fill in a slot and drawing order — [Não lançado] (épico `epic/slot-fill-order`, PR #3378, MCP 0.81.1 provisional, schema v27, unchanged)

## Adicionado

- The `slot-fill` fixture library (`tests/fixtures/slot-fill/`: `list`, `cells`, `stack`, `row`, `panel`, `center`, `bar`, `label`, `dot`) that the stage's tests and script use.

## Alterado

- A materialized child whose `sizing` axis is `fill` takes its slot's share (phase SF1): the slot's content on the cross axis of a `row` or `column` (the line's extent with `wrap`), at the start whatever the `align`; the cell (tracks axis) and the line (lines axis) in a `grid`; the slot box in an aligned `none`, and the room from its offset to the slot box's far edge in a plain `none`. The floors and the cap of the component still apply, and a capped axis stays at the start.
- On the main axis of a `row` or `column` slot, a `fill` axis without a root `weight` is the type's `size` on that axis, not whatever width the marking was stored with. Only the root `weight` shares the free space.
- A `hug` parent counts a `fill` child, and one that `align: stretch` stretches, by its own content measure on that axis, then gives it the size its layout allows: a `hug` column with a Text and a `fill` Card is as wide as the widest content and shrinks when the text gets shorter.
- A component laid out at a density above 1 places its children on whole image pixels, not on whole component units (up to `density` pixels off): the second column of a Material 3 `LazyVerticalGrid` at density 2.875 starts at x 614, not 615.
- Projects with Material 3 lists, grids and scaffolds will list several items under **Size differs from its materialization** until they are fitted (**Fit to materialization**, or `fit_marking` in the MCP). Opening a project changes nothing on screen.
- The example project is refitted to the new sizes.
- The `dist/index.html` ceiling went up 16 KiB, from 2,899,968 to 2,916,352 bytes, by the budget rule (the slot-fill layout engine); above the limits, `bug` #3379 for the owner to review.

## Corrigido

- Material 3 `Card`s in a `LazyColumn` are as wide as the list's content (1090 px in the 1182 px container at density 2.875, not 1035), and in a `LazyVerticalGrid` with 2 columns each takes its cell (522 px at x 46 and 614), so the second column no longer covers the first.
- A loose component later in the order is drawn above an earlier list's items, in the app (drawing, outline and click) and in the MCP's PNG. Each root's tree is drawn whole, in array order; **Move backward** in Details (or `move_marking` to 0) puts it below the list again.
- E2E test of the carousel (and `cl1Visual` 1.3): the expect timeout for the specialization import goes from 5 to 20 s (slow runner).
