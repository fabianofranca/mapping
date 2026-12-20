# Side effects of #5441 on Material 3 and the hug slot — [Não lançado] (épico `epic/m3-fidelity-fixes`, PR #5576, MCP 0.135.1, schema v33)

## Adicionado

- (to be filled by the phases)

## Corrigido

- A `fill` control in a list item's `trailing` slot, or in any row that follows its content, keeps its own size again: a Switch, Checkbox or RadioButton is no longer laid out 1 px wide. A `hug` slot counts a `fill` child with no root `weight` by its own content measure, then gives it the share.
- A Scaffold bottom bar that fits gets no "did not fit in the slot" warning: an empty `hug` slot's area now grows to the side it grows to, so a bar in the `bottomBar` (at the component's far edge) is judged against the room before it.
- Material 3 progress indicator: a `linear` one is 4 high and `fill` wide, a `circular` one is 40 × 40 (both were 48 high).
- Material 3 collapsed `bar` search bar: 64 high, with the painted 56 field at y 8 (nothing painted at y 0..8), as `SearchBarLayout` lays it out; `docked` stays 56. The notice about the status bar says what Compose adds.
- Material 3 chip: the 32 frame paints (fill, outline, shadow and corner), centered in the 48 the chip still lays out, instead of the 48 root painting a 48 high chip.
- Material 3 list item: the doc states the sizes a `switch`, `checkbox` or `radio-button` keeps in `trailing`, and the out-of-date notice that the slot accepts any composable is gone.
- Material 3 segmented button: every segment reserves the check icon's room (18 + 8) and the label stays centered, so the width matches `SegmentedButtonContentMeasurePolicy`.
- Material 3 button code hints: `outlined` and `text` write no `elevation` (they wrote `disabledElevation = 0.dp`), `filled` writes it only with an elevation field filled; the two matching notices are removed.
- Material 3 secure text field code hints: a filled `label` is written as `label = { Text("<label>") }`.

## Alterado

- Material 3 (Compose) library: `version` 24 → 25, with no migration (a project of version 24 lists the changed sizes as "Size differs from its materialization"; Fit fixes them).
