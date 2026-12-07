# Shared folder: one folder outside the projects for the team's people — [Não lançado] (épico `epic/shared-folder`, PR #4552, MCP 0.109.0 (minor), schema v30 unchanged)

## Adicionado

- The shared folder's formats: `mapping-shared-link` 1 (`shared.json` in the project, with the shared folder's id and the relative path to it) and `mapping-shared` 1 (`mapping-shared.json`, the marker at the root of the shared folder), with the path rule, the validity errors and the plan that moves a project's own profiles into the shared folder (`docs/SHARED-FORMAT.md`, `src/model/sharedFolder.ts`, `src/model/peopleMove.ts`).
- A project that declares a shared folder (`shared.json`) uses the people of the team folder: the session finds the folder on this computer when the project opens (asking for the permission in the same click), shows its profiles and writes them there, and keeps the project's own `people/` out of the export. While the folder is not connected the project shows no people.
