# Shared folder: one folder outside the projects for the team's people — [Não lançado] (épico `epic/shared-folder`, PR #4552, MCP 0.109.0 (minor), schema v30 unchanged)

## Adicionado

- The MCP reads the team (SF6): `list_people` (the people of a project, from its own `people/` or from the shared folder it declares, never the photo), the authors of `get_thread`, `list_threads` and `wait_for_comment` with the profile's current name and `role`, and the workspace's `shared/` (`examples/workspace/shared/README.md`, the README paragraph and the `shared/` row of the managed `AGENTS.md` block). The shared folder is read only inside the client's working directory and nothing is written (`docs/MCP.md`, "Roots").
- The shared folder's formats: `mapping-shared-link` 1 (`shared.json` in the project, with the shared folder's id and the relative path to it) and `mapping-shared` 1 (`mapping-shared.json`, the marker at the root of the shared folder), with the path rule, the validity errors and the plan that moves a project's own profiles into the shared folder (`docs/SHARED-FORMAT.md`, `src/model/sharedFolder.ts`, `src/model/peopleMove.ts`).
- A project that declares a shared folder (`shared.json`) uses the people of the team folder: the session finds the folder on this computer when the project opens (asking for the permission in the same click), shows its profiles and writes them there, and keeps the project's own `people/` out of the export. While the folder is not connected the project shows no people.

## Alterado

- Teto do `dist/index.html` subiu 16 KiB, de 3538944 para 3555328, pela regra do orçamento; acima dos limites, `bug` #4586 para o dono revisar
