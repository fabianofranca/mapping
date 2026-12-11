# Shared folder format (`mapping-shared-link` and `mapping-shared`, `formatVersion` 1)

A **shared folder** is one folder outside the projects, whose `people/` holds the team's profiles. A team that works on several projects creates each profile once there, instead of in the `people/` of every project. A project declares the shared folder in a small file of its own, `shared.json`, and the app then uses **only the team's profiles** in that project. A project without the declaration works as before ([`PEOPLE-FORMAT.md`](PEOPLE-FORMAT.md)).

The two files and the rules below live in `src/model/` (`sharedFolder.ts` for the formats and the path rule, `peopleMove.ts` for the move plan) as pure functions used by the app and, later, by the MCP server. The project format is in [`FORMAT.md`](FORMAT.md), the person format in [`PEOPLE-FORMAT.md`](PEOPLE-FORMAT.md).

**The formats are new** (stage #4378, "Shared folder"). `mapping.json` stays on its schema (v30 when the stage landed; v31 since the authorship stage), and the person, specialization, component, proposal and conversation formats do not change. The declaration is outside `mapping.json`, so it does not enter undo or proposals.

## Where it lives

```
workspace/
├── shared/                        # the shared folder: any folder outside the projects
│   ├── mapping-shared.json        # the marker, with the folder's id
│   └── people/                    # the team's profiles, the same files as a project's people/
│       ├── 6f1d2c34-8a5b-4e07-9c13-52b0e7a4d918.json
│       └── 6f1d2c34-8a5b-4e07-9c13-52b0e7a4d918.webp
└── projects/
    └── alpha/
        ├── mapping.json
        ├── shared.json            # the declaration: the shared folder's id and the path to it
        └── people/                # empty (or absent) once the profiles moved to shared/
```

- **`shared.json`** sits at the root of the project folder, next to `mapping.json` and `people/` (`SHARED_LINK_FILE`).
- **`mapping-shared.json`** sits at the root of the shared folder (`SHARED_MARKER_FILE`). A folder is shared because it has this file.
- **`<shared>/people/`** holds the team's profiles with exactly the `mapping-person` format and rules of [`PEOPLE-FORMAT.md`](PEOPLE-FORMAT.md): one file per person, the photo beside it, `revision`, the email as key, duplicates both read.
- The shared folder is general: a later stage may add other team data there without a second declaration.

## The declaration: `shared.json`

```json
{
  "format": "mapping-shared-link",
  "formatVersion": 1,
  "id": "3f0b1c9e-6d2a-4c4e-9a51-7c8e2d1f0a64",
  "path": "../../shared"
}
```

All fields are required. Unknown fields are dropped on read. The canonical text has the keys in the order above, 2-space indentation and a final line break (`serializeSharedLink`).

| Field           | Type    | Rule                                                                                                            |
| --------------- | ------- | --------------------------------------------------------------------------------------------------------------- |
| `format`        | string  | Always `"mapping-shared-link"`.                                                                                 |
| `formatVersion` | integer | `1`. Any other value is an error.                                                                               |
| `id`            | string  | The id of the shared folder's marker: `[A-Za-z0-9._-]`, not starting with a dot, at most 64 (`SHARED_ID_RE`).   |
| `path`          | string  | Relative path from the project folder to the shared folder (see "The path rule"). Normalized on read and write. |

## The marker: `mapping-shared.json`

```json
{
  "format": "mapping-shared",
  "formatVersion": 1,
  "id": "3f0b1c9e-6d2a-4c4e-9a51-7c8e2d1f0a64",
  "createdAt": "2026-12-06T10:00:00.000Z"
}
```

| Field           | Type    | Rule                                                                                                         |
| --------------- | ------- | ------------------------------------------------------------------------------------------------------------ |
| `format`        | string  | Always `"mapping-shared"`.                                                                                   |
| `formatVersion` | integer | `1`. Any other value is an error.                                                                            |
| `id`            | string  | A UUID the app makes when a folder becomes shared. The same rule as the declaration's `id` (`SHARED_ID_RE`). |
| `createdAt`     | string  | ISO 8601; a date with an offset reads as UTC.                                                                |

Unknown fields are dropped on read; the canonical text is built by `serializeSharedMarker`, and `createSharedMarker({ id, at })` builds the marker of a folder that becomes shared.

**The id is what identifies the folder, never the path.** The app checks the folder the person chooses by the marker's id, so a project keeps finding its shared folder wherever the folder is on a computer.

## The path rule

`path` is how the project reaches the shared folder from its own folder. The rule (`isValidSharedPath`, `normalizeSharedPath`):

- relative, with `/` separators, made of **one or more leading `..`** and then **at least one name segment**: `../shared`, `../../shared`, `../../team/shared`;
- no `.`, no `..` after a name, no empty segment (`a//b`);
- no `\`, no `:` (so no drive letter), no control character, and it does not start with `/`;
- at most 1024 characters;
- one trailing `/` is accepted and dropped by `normalizeSharedPath` (`../../shared/` reads as `../../shared`).

| Valid                                                             | Invalid                                                                                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `../shared`, `../../shared`, `../../team/shared`, `../../shared/` | `shared`, `./shared`, `..`, `../..`, `../a/../b`, `../a//b`, `..\shared`, `C:/x`, `/abs`, a control character, 1025 characters |

`DEFAULT_SHARED_PATH` is `../../shared`: the layout of `examples/workspace/`, where a project is `projects/<name>/` and the shared folder is `shared/`.

## Validity errors

Reading returns the errors with the exact path, as `parsePersonText` does (`path: message`). The texts are the real ones:

| Case                               | Error                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------ |
| Not valid JSON                     | `invalid JSON: <reason>`                                                             |
| Wrong `format`                     | `format: must be "mapping-shared-link"` (or `"mapping-shared"` in the marker)        |
| Wrong `formatVersion`              | `formatVersion: must be 1`                                                           |
| `id` outside the rule              | `id: invalid id; use [A-Za-z0-9._-], not starting with a dot`                        |
| `path` outside the rule            | `path: invalid path; use a relative path that leaves the project, like ../../shared` |
| `createdAt` is not a date (marker) | `createdAt: invalid date; use ISO 8601 (UTC)`                                        |

A file with several errors reports all of them, one per line.

## The move

When a project that has its own `people/` starts using a shared folder, the app moves the profiles. `planPeopleMove(own, team)` (`src/model/peopleMove.ts`, pure) decides; the session executes. Every readable own profile lands in exactly one of three lists, each in id order:

- **The match** is the team profile with the **same id**; otherwise the team profile that answers the own profile's email (`personFor` over `peopleDirectory(team, [])`: case and spaces ignored).
- **No match → `copy`**: the profile goes to the shared folder as it is (same id and text), with its photo.
- **A match**: the **newer** `updatedAt` wins (compared as instants; a tie keeps the team's).
  - own newer → **`update`** (`{ own, team }`): the team profile takes the own name, email, role, color and photo;
  - team newer or tied → **`drop`** (`{ own, team }`): the own file goes and the team's stays.
- **Two own profiles matched to the same team profile**: only the newest (then the smaller id) may `update`; the other is a `drop`.
- **An update can leave two team profiles with one email** (the own profile matched by id takes an email that another team profile already has). The plan does not refuse it: duplicates are read and marked by the People dialog, as in [`PEOPLE-FORMAT.md`](PEOPLE-FORMAT.md) ("The email as key").
- **Two own profiles with the same email and no match** are both copied: they stay duplicates, marked by the People dialog as today.

An unreadable own file is never moved or deleted (it is not in the plan). After the shared folder received the copies and updates and the declaration was written, the moved and dropped own profiles are deleted from the project's `people/` (the person file, then the photo).

## Who writes what

- **Only the app session writes `shared.json`** (`session.shared`) and the shared folder's `people/` (`session.people`), outside undo, history and proposals. The marker is written once, when an empty folder becomes shared.
- **A project opened read-only** ignores its `shared.json`.
- The app never checks the path: it asks for the folder, reads the marker's id and compares it with the declaration's.
- The shared folder's profiles follow the revision check of [`PEOPLE-FORMAT.md`](PEOPLE-FORMAT.md) ("`revision` and writing").

## The MCP read

The MCP server reads the shared folder and never writes it (`mcp/people.ts`):

- `loadProjectPeople` reads the project's `shared.json`. With none, or an invalid one (a `shared-link-invalid` warning), it lists the project's own `people/`.
- A valid declaration is followed at its path, only when the folder's real path is inside the client's working directory and its marker has the declared id; otherwise it looks for a `shared/` with the same id in the folders above the project, up to the working directory.
- `list_people { project }` answers `source` (`shared` or `project`), `shared` (`path`, `status` `found` or `not-found`, `folder` relative to the working directory, `fallback`, and, when not found, `reason` (`missing`, `other-id`, `outside-working-directory`) with a `hint`), the people with name, email, role and color (never the photo, sorted by name) and `invalid`, the count of person files that could not be read. A folder not found lists no people.
- It reads only the marker and `people/*.json`, never follows a link out of the working directory and writes nothing. The conversation tools (`get_thread`, `list_threads`, `wait_for_comment`) use the same people to show an author's current name and `role`.

## Zip, local project and read-only

- **Exported zip:** carries only the project's **own** `people/`, exactly as on disk, and never the team's profiles and never `shared.json`. A project that uses the shared folder exports the profiles still left in its own `people/` (normally none).
- **Local project** (IndexedDB) and the **History snapshot**: no shared folder; they are unchanged.
- **Read-only project:** no shared folder; its `shared.json` is ignored and nothing is written.
- **Not connected on this computer** (another browser, a teammate's machine, permission dropped): the project opens and works as a project with no people. Connecting the folder makes the profiles appear without reopening.
