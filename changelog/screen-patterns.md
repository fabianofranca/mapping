# Screen patterns — [Não lançado] (épico `epic/screen-patterns`, PR #4389, MCP 0.107.0 (minor), schema v30 unchanged)

## Adicionado

- A specialization may list the screen patterns of its library in a `patterns` root key (specialization `formatVersion` 32): `id`, `name`, `description`, `when`, `whenNot`, `aliases`, `file` (a `.json` pattern file in the package), `doc` and `appliesIn`. A library without patterns stays valid, with no error or warning.
- `validate_library` and `validate_specialization` show `patterns` in the `spec` block: the number of screen patterns the library lists (0 without the key).
- A library's pattern file (`{ "tree", "states"? }`) is now checked by `validate_library` and by the app when a package is read: its shape at level 1, and every node at level 2 against the library's own types, fields and slots (type, own-specialization prefix, component, values, root slot, unknown slot, children with no slot), with the warnings `no slot of "<type>" accepts "<child>"` and `the slot "<slot>" of "<type>" takes at most <n>`. The `ui` reference library ships two patterns (`team-list` with its `empty`, `loading` and `error` states, and `team-list-wide`), proven by creating each one with `create_tree` and comparing it with the fixture screens.
- `list_patterns` and `get_pattern` (read-only): `list_patterns` lists the screen patterns of the libraries in scope (`project`, `project` + `specId` or `path`) and, with `project`, the screens the project already has, ranked by a question with a reason per entry; `get_pattern` returns one pattern's tree and states in the form `create_tree` takes. The agent guide, the `screen-builder` playbook and the `spec-author` skill describe them.
- MCP minor, schema unchanged, specialization `formatVersion` 32, component `formatVersion` 4 unchanged.

## Alterado

- The `dist/index.html` ceiling went up 16 KiB, from 3473408 to 3489792, by the budget rule; above the limits, a `bug` (#4394) for the owner to review.
