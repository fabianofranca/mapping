# A child that takes only what it needs and shrinks when space runs out (Compose weight fill = false, CSS flex 0 1 auto, Flutter Flexible loose) — [Não lançado] (épico `epic/weight-fill`, PR #5677, MCP 0.139.0, schema v35)

## Adicionado

- A component template node and the component root take `weightFill` next to `weight` (component `formatVersion` 6, `component (provisional)`; a boolean or an expression, default `true`, only valid next to `weight`): `false` makes the child take only its own size within its share, like Compose's `Modifier.weight(w, fill = false)`, and what it leaves of the share stays in the slot. The template (`instantiate`, also under a `hug` parent) and `layoutScreen` read it; a component without `weightFill` draws exactly as before (WF2 of #5622).
