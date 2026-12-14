# Library format requests — [Não lançado] (épico `epic/library-format-requests`, PR #5260, MCP 0.129.0, schema v32 unchanged, spec format 42 provisional)

## Alterado

- Provisional entry: each phase adds its item here.

## Corrigido

- `validate_library` level 3 and `plan_library_update` draw the inner components of `component` nodes with the library's icons and inline formats, so an inner `icon` node no longer gives a false `unknown icon` warning (a real unknown icon still warns once) (#5138).
