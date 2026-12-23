# Project person format (`mapping-person`, `formatVersion` 1)

A **person** is a profile of someone who works on the project: name, email, role, color and an optional photo. Profiles live in the project folder, one file per person, so they travel with it (git, a shared drive, the exported zip) and two people who create a profile at the same time on two machines never conflict. A profile **signs, it does not protect**: it is not a login, and anyone who opens the project may pick or edit any profile.

The project format is in [`FORMAT.md`](FORMAT.md) and the conversation format is in [`COMMENT-FORMAT.md`](COMMENT-FORMAT.md).

**The format is new** (stage #4146, "Project people"). `mapping.json` stays on schema 29 and the spec, component, proposal and conversation formats do not change. The MCP server **reads** the profiles (`list_people`, and the authors' current name and role in the conversations) and never writes them: the agent keeps signing with its own name and has no profile.

Validation (zod) and all the rules live in `src/model/` (`people.ts` and `peopleDirectory.ts`), as pure functions used by the app. This document is not served by the MCP.

## Where it lives

```
my-project/
├── mapping.json
├── comments/
└── people/
    ├── 6f1d2c34-8a5b-4e07-9c13-52b0e7a4d918.json    # the person
    ├── 6f1d2c34-8a5b-4e07-9c13-52b0e7a4d918.webp    # the photo (optional)
    └── b0c47e92-1d3f-48a6-a5e1-9f8d2c63b7a0.json
```

- **One file per person**, at `people/<id>.json`. The photo, when there is one, sits next to it as `people/<id>.webp` or `people/<id>.jpg`.
- The `id` is a UUID made by the app. It becomes a file name, so it follows the conversation id rule: only `[A-Za-z0-9._-]`, not starting with a dot (`PERSON_ID_RE`). The same `id` is in the file name and in the field.
- **Outside `mapping.json`.** A profile does not enter undo, does not become a proposal and does not raise the schema.
- `repairProject` (mechanical repair) and the session cleanup **never read** `people/`: nothing deletes a profile on its own.
- Only the app session writes `people/` (as it does `comments/`).
- **The shared location** (stage #4378). A project may declare a **shared folder** in `shared.json`; the profiles then live in `<shared>/people/`, with exactly this format and these rules, and the project's own `people/` is what the move empties into it. A project that declares one uses only the team's profiles; one that does not keeps using its own `people/`. The two files, the path rule and the move are in [`SHARED-FORMAT.md`](SHARED-FORMAT.md).

## Example

```json
{
  "format": "mapping-person",
  "formatVersion": 1,
  "id": "6f1d2c34-8a5b-4e07-9c13-52b0e7a4d918",
  "name": "Marina Alves",
  "email": "marina@example.com",
  "role": "Designer",
  "color": "teal",
  "photo": "6f1d2c34-8a5b-4e07-9c13-52b0e7a4d918.webp",
  "createdAt": "2026-12-04T13:20:11.000Z",
  "updatedAt": "2026-12-05T09:02:45.000Z",
  "revision": 3
}
```

## Root fields

All fields are required; the empty value is `null`. Unknown fields are dropped on read (a new version of the format raises `formatVersion`).

| Field                    | Type             | Rule                                                                                                      |
| ------------------------ | ---------------- | --------------------------------------------------------------------------------------------------------- |
| `format`                 | string           | Always `"mapping-person"`.                                                                                |
| `formatVersion`          | integer          | `1`. Any other value is an error.                                                                         |
| `id`                     | string           | `[A-Za-z0-9._-]`, not starting with a dot (`PERSON_ID_RE`). The file name without `.json`.                |
| `name`                   | string           | Not empty after trimming, at most 80 characters (`PERSON_NAME_MAX`).                                      |
| `email`                  | string           | `something@something`, without spaces or a second `@`. Trimmed. Compared normalized (trimmed, lowercase). |
| `role`                   | string or `null` | At most 60 characters (`PERSON_ROLE_MAX`). An empty text reads as `null`.                                 |
| `color`                  | string           | One of `blue`, `teal`, `green`, `amber`, `orange`, `red`, `pink`, `purple` (`PERSON_COLORS`).             |
| `photo`                  | string or `null` | The photo's file name in `people/`: `<id>.webp` or `<id>.jpg`.                                            |
| `createdAt`, `updatedAt` | string           | ISO 8601; a date with an offset reads as UTC.                                                             |
| `revision`               | integer          | At least 0. Raised by 1 on every write.                                                                   |

## Validity rules

Reading returns the errors with the exact path, as `parseThreadText` does (`path: message`). The texts are the real ones:

| Case                           | Error                                                         |
| ------------------------------ | ------------------------------------------------------------- |
| Not valid JSON                 | `invalid JSON: <reason>`                                      |
| Another `format`               | `format: must be "mapping-person"`                            |
| Another `formatVersion`        | `formatVersion: must be 1`                                    |
| Bad `id`                       | `id: invalid id; use [A-Za-z0-9._-], not starting with a dot` |
| Empty `name`                   | `name: cannot be empty`                                       |
| `name` too long                | `name: at most 80 characters`                                 |
| Bad `email`                    | `email: invalid email; use something@something`               |
| `role` too long                | `role: at most 60 characters`                                 |
| Bad `createdAt` or `updatedAt` | `createdAt: invalid date; use ISO 8601 (UTC)`                 |
| `photo` not named after the id | `photo: must be "<id>.webp" or "<id>.jpg"`                    |
| Bad `revision`                 | `revision: …` (an integer of 0 or more)                       |

An **unknown `color` is not an error**: it reads as the color derived from the email (`personColorFor`), so a newer palette does not break an older app. An invalid file is listed as a problem apart and does not take the other profiles down.

The canonical text (`serializePerson`) has the keys in the order of the table, 2-space indentation and a line break at the end, so `parsePersonText(serializePerson(p))` gives `p` back.

## The photo

A square of 256×256 pixels, WebP (or JPEG when the browser does not encode WebP), drawn as a circle by the interface. The file name is in `photo`; "no photo" is `photo: null` with no file. The model only knows the name and the path (`personPhotoPath`); decoding, cropping and encoding live in the storage layer.

## The email as key

The email ties a profile to the messages (`author.email`), to git commits and to the device's memory of who it is. Creating or editing a profile refuses an email that another readable profile already has (`person-email-taken`).

Two files with the same email (a git merge of two creations) are **both read**: lookups answer the one with the latest `updatedAt` (on a tie, the smaller `id`), and the People dialog marks both so one can be removed. Nothing merges or deletes them on its own.

## The directory

`peopleDirectory(people, threads)` (`src/model/peopleDirectory.ts`, memoized by the two lists) gives:

- `profiles`: every readable profile, by name;
- `authors`: the people who appear **only in conversations** (human messages and `resolved.by`) whose email matches no profile, with `profile: null` ("No profile"), named by their latest message. The agent is never a person;
- `duplicates`: the groups of profiles that share an email, the answering profile (`winner`) first.

`personFor(directory, email)` finds the profile that answers an email (case and spaces ignored). `faceOf(directory, author)` gives what to draw: the profile's **current** name, initials, color and photo path when the author's email has a profile (the name stored in a message does not win), and the stored name with the color derived from the email otherwise.

## Who writes what

- **Only the app session** writes `people/` (`session.people`, the store in `src/store/people.ts`), as it does `comments/`. No component writes to storage: the interface calls the store.
- **The MCP server never writes `people/`.** It reads it (the project's own, or the shared folder's, [`SHARED-FORMAT.md`](SHARED-FORMAT.md)) through `mcp/people.ts`: `list_people` lists the profiles without the photo, and `get_thread`, `list_threads` and `wait_for_comment` show an author whose email has a profile with the profile's current name and `role`. The agent has no profile (`role: null`).
- **By hand or by git:** whoever edits a person file outside the app must keep the format valid (see "Validity rules"). The app reads what it can and never overwrites a file it cannot read.

## `revision` and writing

Every write **rereads the person file** before writing:

1. If the text differs from what the session last read or wrote (another machine, an editor, git), it adopts the disk version.
2. **It redoes the operation on it** (`updatePerson` is a pure function of the person) and writes `revision + 1`.
3. A file that became unreadable is **not overwritten**: the operation answers `unreadable`, and the file becomes a problem listed apart from the profiles, recorded in the error log as `people.invalid` (read it in **Settings** › **About** › **Copy**).

The operations follow the same rules as the conversations:

- **`create`** refuses an id that already exists (`exists`) and an email that another readable profile has (`person-email-taken`).
- **`setPhoto`** writes the photo file first, then the person file that names it. The person file is always written, with `revision + 1`, even when only the photo bytes change and the file name stays the same. An older photo with another name is deleted only after that.
- **`removePhoto`** writes the person file with `photo: null` and then deletes the photo file.
- **`remove`** deletes the person file and then its photo.
- **`scan`** (run by `session.sync`, folder only, by stamp, reading only what changed) reports the profiles added, changed or removed from outside. It never writes.

## Zip, local project and read-only

- **Exported zip:** carries `people/`: the person files as they are on disk, the photos as bytes, the exact text of invalid files, and a photo that sits next to an invalid file. Nothing is lost for not being understood.
  - **With a shared folder** (stage #4378): the zip carries only the project's own `people/`, exactly as on disk, never the team's profiles and never `shared.json` ([`SHARED-FORMAT.md`](SHARED-FORMAT.md)).
- **Local project** (IndexedDB): writes the same paths and marks the project as "not exported".
- **Read-only:** in a project opened for reading, or with a storage that has no people methods, every write is refused with `read-only`.
- **History snapshot storage:** the History view's storage (`SnapshotStorage`) has no people methods, so the snapshot shows no people writes and nothing is written there.

## The git limit

- **Two edits of the same profile on two machines** give a textual git conflict in the person file. Solve it by hand, as with a conversation: keep the valid content, keep the greater `revision`, and make the file valid JSON again.
- **Two people creating profiles at the same time never conflict**, because each person has its own file.
- **Two files with the same email** (a merge of two creations) are both read. See "The email as key".

## API in `src/model/`

- `people.ts`: `PERSON_FORMAT`, `PERSON_FORMAT_VERSION`, `PEOPLE_DIR`, `PERSON_ID_RE`, `PERSON_NAME_MAX`, `PERSON_ROLE_MAX`, `PERSON_COLORS`, `personColorFor`, `isValidEmail`, `personFilePath`, `personPhotoPath`, `personSchema`, `parsePerson`, `parsePersonText`, `serializePerson`, `createPerson`, `updatePerson` and `PersonError`.
- `peopleDirectory.ts`: `peopleDirectory`, `personFor` and `faceOf`.
- `createPerson` starts at `revision` 0 with the color derived from the email unless one is given. `updatePerson` returns `revision + 1` with the new `updatedAt`, or **the same object** when nothing changes. Both throw `PersonError` with `invalid-person` (the errors above) or `person-email-taken` (when the profiles of the project are passed in `others`).
