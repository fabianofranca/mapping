# Shared folder: one folder outside the projects for the team's people — [Não lançado] (épico `epic/shared-folder`, PR #4552, MCP 0.109.0 (minor), schema v30 unchanged)

## Adicionado

- The shared folder's formats: `mapping-shared-link` 1 (`shared.json` in the project, with the shared folder's id and the relative path to it) and `mapping-shared` 1 (`mapping-shared.json`, the marker at the root of the shared folder), with the path rule, the validity errors and the plan that moves a project's own profiles into the shared folder (`docs/SHARED-FORMAT.md`, `src/model/sharedFolder.ts`, `src/model/peopleMove.ts`).
