# Reference fidelity — [Não lançado] (épico `epic/reference-fidelity`, PR #5452, MCP 0.134.0 provisional, schema v32)

## Alterado

- **A `fill` main axis takes the remaining space (B1, #5441).** In a `row` or `column` slot, a materialized child whose `sizing` on the main axis is `fill` and that has no root `weight` counts as a `weight` of 1: it shares the free space with the other `fill` and weighted children, within the floors and ceiling of a weighted child, in the app, the MCP and the previews. `itemSize`, a `hug` parent, `grid` and `none` slots and Fit / `fit_marking` are unchanged. A Material 3 `button` with `width: "fill"` in a 328 `row` is now 328 wide (it was 136). Opening an old project changes nothing on screen, but a project with `fill` children in rows and columns lists **Size differs from its materialization** items; Fit / `fit_marking` fixes them.
