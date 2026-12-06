# Screen patterns — [Não lançado] (épico `epic/screen-patterns`, PR #4389, MCP 0.107.0 (minor), schema v30 unchanged)

## Adicionado

- A specialization may list the screen patterns of its library in a `patterns` root key (specialization `formatVersion` 32): `id`, `name`, `description`, `when`, `whenNot`, `aliases`, `file` (a `.json` pattern file in the package), `doc` and `appliesIn`. A library without patterns stays valid, with no error or warning.
- `validate_library` and `validate_specialization` show `patterns` in the `spec` block: the number of screen patterns the library lists (0 without the key).
- MCP minor, schema unchanged, specialization `formatVersion` 32, component `formatVersion` 4 unchanged.

## Alterado

- Teto do `dist/index.html` subiu 16 KiB, de 3473408 para 3489792, pela regra do orçamento; acima dos limites, `bug` para o dono revisar.
