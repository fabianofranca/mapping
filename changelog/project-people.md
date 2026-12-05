# Project people — [Não lançado] (épico `epic/project-people`, PR #4209, MCP 0.101.2 (provisional), schema v29, unchanged)

## Adicionado

- Stage #4146 in progress: details are filled in as the phases land.
- **The `mapping-person` format (PE1, stage #4146):** a project person is one file per person (`people/<id>.json`, plus an optional photo), with name, email, role, color and the photo's file name. The model reads and writes it with exact error paths (`parsePersonText`, `serializePerson`, `createPerson`, `updatePerson`) and answers who is who (`peopleDirectory`, `personFor`, `faceOf`): the profiles, the authors who appear only in conversations, and duplicate emails. `docs/PEOPLE-FORMAT.md` describes it and the `docs/FORMAT.md` tree gains `people/`. Nothing in the app uses it yet. The MCP gets a patch (0.101.2, provisional) with no change in behavior.
- **Storage of `people/` (PE2, stage #4146):** the folder, the project on this device and the zip now hold `people/<id>.json` and the photo `people/<id>.(webp|jpg|png)`; the zip brings back the text of every file, an invalid one too, and the photo bytes identical. `src/storage/loadPeople.ts` reads and validates them on open (a bad file is listed apart and reported as `people.invalid`, never taking the others down), and `src/storage/personPhoto.ts` crops a square photo to 256×256 WebP (JPEG where the browser cannot encode WebP). A storage without the people methods reads as a project with no people. Nothing in the app uses it yet.

## Alterado

- The ceiling of `dist/index.html` rose 16 KiB, from 3211264 to 3227648, by the budget rule; above the limits, `bug` #4235 for the owner to review
