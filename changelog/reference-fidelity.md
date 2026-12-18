# Reference fidelity — [Não lançado] (épico `epic/reference-fidelity`, PR #5452, MCP 0.134.0 provisional, schema v32)

## Adicionado

- **The scrolling slot: `layout.scroll` (B2, #5441).** A `row`, `column` or `grid` slot can say `"scroll": true` (component `formatVersion` 4, no version raise, a literal boolean). On the scroll axis (the width of a `row`, the height of a `column` and of a vertical grid) a `fill` child is its content size, as Compose's lazy lists give it, a root `weight` shares nothing, and the content may pass the slot's box with no `content is larger than the container` warning and no `component-overflow`; `itemSize` still sets each page and the cross axis is unchanged. Refused with `scroll is only valid on a slot`, `scroll needs a row, column or grid layout`, `expected true or false` and, before version 4, `only allowed with formatVersion 4`, at `layout.scroll`. An older app or MCP refuses the key (`unknown key: scroll`).

## Alterado

- **A `fill` main axis takes the remaining space (B1, #5441).** In a `row` or `column` slot, a materialized child whose `sizing` on the main axis is `fill` and that has no root `weight` counts as a `weight` of 1: it shares the free space with the other `fill` and weighted children, within the floors and ceiling of a weighted child, in the app, the MCP and the previews. `itemSize`, `grid` and `none` slots and Fit / `fit_marking` are unchanged. A `hug` parent counts such a child like a weighted one, at its floor (`minSize`), so a `hug` row of `fill` children without a floor shrinks to the floors, where it used to count each at the type's `size`; a `wrap` slot breaks its lines by those floors. A Material 3 `button` with `width: "fill"` in a 328 `row` is now 328 wide (it was 136). Opening an old project changes nothing on screen, but a project with `fill` children in rows and columns lists **Size differs from its materialization** items; Fit / `fit_marking` fixes them.

## Corrigido

- **The Material 3 Scaffold content lies between the bars (A1, #5441; library version 24).** The `scaffold` template is now a column (`topBar` and `bottomBar` `hug`, `content` `fill`; the floating action button and the snackbar host stay absolute), so on a 360 × 800 screen the content is 64..720 with a small top bar and a navigation bar, 112..720 with a medium one (no `component-overflow`) and 64..800 with no bottom bar, whatever the creation order. A project on library 23 is relaid out on the update.
