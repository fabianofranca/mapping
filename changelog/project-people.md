# Project people — [Não lançado] (épico `epic/project-people`, PR #4209, MCP 0.101.2 (provisional), schema v29, unchanged)

## Adicionado

- Stage #4146 in progress: details are filled in as the phases land.
- **The `mapping-person` format (PE1, stage #4146):** a project person is one file per person (`people/<id>.json`, plus an optional photo), with name, email, role, color and the photo's file name. The model reads and writes it with exact error paths (`parsePersonText`, `serializePerson`, `createPerson`, `updatePerson`) and answers who is who (`peopleDirectory`, `personFor`, `faceOf`): the profiles, the authors who appear only in conversations, and duplicate emails. `docs/PEOPLE-FORMAT.md` describes it and the `docs/FORMAT.md` tree gains `people/`. Nothing in the app uses it yet. The MCP gets a patch (0.101.2, provisional) with no change in behavior.
