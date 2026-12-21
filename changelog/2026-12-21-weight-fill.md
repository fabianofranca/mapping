# A child that takes only what it needs and shrinks when space runs out (Compose weight fill = false, CSS flex 0 1 auto, Flutter Flexible loose) — 2026-12-21 (épico `epic/weight-fill`, PR #5677, MCP 0.139.0, schema v35)

## Adicionado

- Schema v35: a marking carries `weightFill`, whether a weighted child takes its whole share (the default) or only what it needs and shrinks when the space runs out. Set in Details › In the parent (**Takes**), by `create_marking`/`update_marking`, the tree tools and proposals (`formatVersion` 24). Nothing reads it in the drawing yet (phase WF3).
- A component template node and the component root take `weightFill` next to `weight` (component `formatVersion` 6, `component (provisional)`; a boolean or an expression, default `true`, only valid next to `weight`): `false` makes the child take only its own size within its share, like Compose's `Modifier.weight(w, fill = false)`, and what it leaves of the share stays in the slot. The template (`instantiate`, also under a `hug` parent) and `layoutScreen` read it; a component without `weightFill` draws exactly as before (WF2 of #5622).
- Arrange reads `weightFill` (the marking's own, or the root's for a marking with no `weight`): a `weightFill: false` child takes only what it needs within its share (`min(own size, share)`, a `hug` text wrapped at the share, an `ellipsis` text cut at it), and what it leaves of the share stays in the slot instead of going to a sibling; in a `hug` parent the share comes from the space the parent was passed, and with none the child takes its own size. Fit leaves the axis alone; a change of `weightFill` lays the tree out in the same undo entry. Nothing changes for a project without `weightFill: false` (WF3 of #5622).
- A library writes the weight's `fill` in code: `{weightFill}` in a `platforms[].layout` template (`true` or `false`, the marking's `weightFill` or `true` without it) with `values.<layout type>.weightFill` to translate it (`Modifier.weight({weight}f{weightFill})` gives `Modifier.weight(1f, fill = false)` and `Modifier.weight(2f)`), `layout.weightFill` on each node of `get_code_hints`, and `property: "weightFill"` in the `field-to-marking` migration step (specialization `formatVersion` 47, `spec (provisional)`). No bundled library changes.

## Corrigido

- `get_code_hints` returns `layout` on the children of a component with a single slot, which store no `slot` (CL1 of #5622).
- A `hug` row or column that mixes a `weightFill: false` child with other weighted children no longer squeezes them or overflows its box (closing of #5622).
