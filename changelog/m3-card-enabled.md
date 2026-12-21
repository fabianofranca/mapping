# Integrated delivery: Material 3 card enabled and disabled look — [Não lançado] (épico `epic/m3-card-enabled`, PR #5673, MCP 0.137.1, schema v34)

## Adicionado

- The Material 3 (Compose) `card` type gains the `enabled` field and the disabled look of its three styles (`filled`, `elevated`, `outlined`): container, border, shadow and texts, with no state layer; `get_code_hints` writes `enabled = false`.

## Alterado

- The Material 3 (Compose) library goes from version 25 to 26 (additive, no `migrations`).
