# Side effects of #5441 on Material 3 and the hug slot — [Não lançado] (épico `epic/m3-fidelity-fixes`, PR #5576, MCP 0.135.1, schema v33)

## Adicionado

- (to be filled by the phases)

## Corrigido

- A `fill` control in a list item's `trailing` slot, or in any row that follows its content, keeps its own size again: a Switch, Checkbox or RadioButton is no longer laid out 1 px wide. A `hug` slot counts a `fill` child with no root `weight` by its own content measure, then gives it the share.
- A Scaffold bottom bar that fits gets no "did not fit in the slot" warning: an empty `hug` slot's area now grows to the side it grows to, so a bar in the `bottomBar` (at the component's far edge) is judged against the room before it.
