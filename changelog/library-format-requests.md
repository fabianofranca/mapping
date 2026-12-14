# Library format requests — [Não lançado] (épico `epic/library-format-requests`, PR #5260, MCP 0.129.0, schema v32 unchanged, spec format 42 provisional)

## Alterado

- Provisional entry: each phase adds its item here.

## Corrigido

- `search_components` and the Catalog no longer infer an emphasis from an `enum` of icon names or color roles: an enum whose key does not read as an emphasis field counts only when every option reads as an emphasis level (#5139).
