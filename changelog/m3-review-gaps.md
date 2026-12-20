# Integrated delivery: M3 review gaps — [Não lançado] (épico `epic/m3-review-gaps`, PR #5575, MCP 0.136.0, schema v33)

## Adicionado

- **A1 — `$ln`, `$log` and `anchor.offset` by expression** (component `formatVersion` 4, no raise). `{ "$ln": a }` (natural logarithm) and `{ "$log": [a, base] }` are two new numeric operations; `a ≤ 0`, `base ≤ 0` or `base = 1` give no value. `anchor.offset.main` and `.cross` of the component root take a number or a numeric expression, evaluated with the instance's values (an empty result counts as 0), read the same by the drawing, Snap and a new instance (the MCP batch uses the creation's values). An older app or MCP refuses the new keys at their path.
