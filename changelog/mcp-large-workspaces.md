# MCP on large workspaces — [Não lançado] (épico `epic/mcp-large-workspaces`, PR #4302, MCP 0.105.0 (minor, provisional), schema v29 unchanged)

## Adicionado

- Stage #4074 in progress: details are filled in as the phases land.
- `get_component` takes `include` (`component`, `code`, `examples`) and answers `omitted` (what the default left out, with its bytes) and `optionSets` (a long option list shared by several fields, once; the fields carry `optionSet` and `optionCount`).
- `npm run perf:mcp`: times the MCP server over stdio on a 14 MB project and the material3-compose package (`--runs <k>`, `--write <dir>`).
- Script R99 ("The MCP on a large workspace") in `docs/TESTING.md`: 12 steps on the workspace `npm run perf:mcp -- --write` writes, with the caps and the measurement of the epic's build; it sits in block 2 of the full round.

## Alterado

- The MCP parses a project once while its `mapping.json` and `specs/` copies do not change; repeated calls on a large project no longer reparse it.
- `list_threads` answers at once when the project has no conversation; `list_projects` no longer loads the libraries' components. The thread tools load without fonts.
- `get_component` is compact by default: the component JSON, the `code` view and the external examples' JSON come with `include`; a long option list shared by several fields comes once in `optionSets`.
- A library package is read and validated once while its files do not change: the plan, the renders and the proposal of a batch that applies it no longer validate it again, and they give the same warnings.
- The tool input schemas carry the operation list once per tool (`$ref`), and the legacy image operations are one line each: the input schemas of `tools/list` go from about 689 KB to 503 KB (`render_container` from 147 KB to 63 KB).
