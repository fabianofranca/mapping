# MCP on large workspaces — [Não lançado] (épico `epic/mcp-large-workspaces`, PR #4302, MCP 0.105.0 (minor, provisional), schema v29 unchanged)

## Adicionado

- Stage #4074 in progress: details are filled in as the phases land.
- `npm run perf:mcp`: times the MCP server over stdio on a 14 MB project and the material3-compose package (`--runs <k>`, `--write <dir>`).

## Alterado

- The MCP parses a project once while its `mapping.json` and `specs/` copies do not change; repeated calls on a large project no longer reparse it.
- `list_threads` answers at once when the project has no conversation; `list_projects` no longer loads the libraries' components. The thread tools load without fonts.
- A library package is read and validated once while its files do not change: the plan, the renders and the proposal of a batch that applies it no longer validate it again, and they give the same warnings.
