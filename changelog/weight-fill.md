# A child that takes only what it needs and shrinks when space runs out (Compose weight fill = false, CSS flex 0 1 auto, Flutter Flexible loose) — [Não lançado] (épico `epic/weight-fill`, PR #5677, MCP 0.139.0, schema v35)

## Adicionado

- Schema v35: a marking carries `weightFill`, whether a weighted child takes its whole share (the default) or only what it needs and shrinks when the space runs out. Set in Details › In the parent (**Takes**), by `create_marking`/`update_marking`, the tree tools and proposals (`formatVersion` 24). Nothing reads it in the drawing yet (phase WF3).
