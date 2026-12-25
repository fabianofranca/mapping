# Format of `mapping.json` (schema v36)

The project is a folder (or a zip with the same content) with `mapping.json`, `images/` (the containers' image files) and,
if any specializations are applied, `specs/` (and, if there are change proposals, `proposals/`). All the markings' coordinates are
**whole pixels of the container's original image** (`containers[].file`, with the EXIF orientation already applied), with one exception
since v13: the **canvas marking** (`containerId` null), whose `rect` is in canvas units (see "Fields of v13 (containment)").

```
my-project/
├── .gitignore        # folder mode only, created with the project: ignores backups/
├── mapping.json
├── images/
├── specs/            # copies of the applied specializations (see SPEC-FORMAT.md)
│   ├── sdui.json
│   ├── data-model.json
│   └── material3/    # library package (formatVersion 4): the specialization's folder
│       ├── material3.spec.json
│       ├── components/ docs/ examples/ fonts/
├── icons/            # icon packs of the project (v30): one `mapping-icons` file per pack, `icons/<id>.json`
├── proposals/        # change proposals (see PROPOSAL-FORMAT.md)
│   └── 8c1f…/
│       ├── proposal.json
│       └── images/   # new or replaced images, until they are accepted
├── comments/         # anchored comments, one per file; the resolved ones in comments/resolved/ (see COMMENT-FORMAT.md)
├── people/           # project people, one file per person (and an optional photo), see PEOPLE-FORMAT.md
├── shared.json       # optional: the shared folder this project uses for its people (outside mapping.json), see SHARED-FORMAT.md
└── backups/          # folder mode only: originals saved before migrating the schema
    └── mapping.v1.20260930-143015.json
```

When a `mapping.json` of an old version is opened, the app migrates it in memory and, **before the first
save**, stores the original text in `backups/mapping.v<version>.<YYYYMMDD-HHMMSS>.json`
(local time). When a project is **created** in a folder, the app also writes a `.gitignore` with `backups/`
(or appends the line to an existing `.gitignore`, without overwriting it), for those who version the folder
with git. In local mode, the backup stays in the browser's storage (the 3 most recent
per project). The `backups/` folder is not part of the project: the exported zip does not include it.

```json
{
  "schemaVersion": 25,
  "revision": 0,
  "app": "mapping",
  "coordinateSystem": "image-pixels-exif-oriented",
  "project": { "id": "6f1c…", "name": "Car", "createdAt": "…", "updatedAt": "…" },
  "specializations": [],
  "platformRepos": {},
  "docRepos": {},
  "pages": [{ "id": "PG1", "name": "Page 1" }],
  "layers": [{ "id": "L1", "name": "Components", "color": "#E53935", "spec": null }],
  "containers": [
    {
      "id": "I1",
      "name": "Home Screen",
      "file": "images/home.webp",
      "width": 1182,
      "height": 2560,
      "placement": { "x": 0, "y": 0, "scale": 0.4 },
      "parentId": null,
      "markingColor": null,
      "locked": false,
      "source": null,
      "background": null
    }
  ],
  "markings": [
    {
      "id": "M1",
      "containerId": "I1",
      "parentId": null,
      "name": "Button",
      "rect": { "x": 10, "y": 20, "width": 300, "height": 80 },
      "needsReview": false,
      "locked": false,
      "floating": false,
      "source": { "system": "design-tool", "id": "12:34", "url": null }
    }
  ],
  "perspectives": [],
  "arrivals": [],
  "annotations": [
    {
      "id": "A1",
      "markingId": "M1",
      "layerId": "L1",
      "name": "Button",
      "parentAnnotationId": null,
      "type": null,
      "values": null,
      "entries": [{ "id": "E1", "key": "style", "value": "primary" }]
    }
  ]
}
```

## Field reference

All the fields below are **required** (none is omitted; "empty" is `null`). Ids are
non-empty strings, unique within their collection (the app generates `crypto.randomUUID()`; short ids
such as `M1` in the examples are valid too). Colors are `#RRGGBB`.

**Root**

| Field              | Type    | Description                                                                                                                                 |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `schemaVersion`    | `36`    | Schema version.                                                                                                                             |
| `revision`         | integer | Write counter (v6, see below).                                                                                                              |
| `app`              | string  | Always `"mapping"` (reading also accepts `"mapeador-imagens"`).                                                                             |
| `coordinateSystem` | string  | Always `"image-pixels-exif-oriented"`: image pixels, EXIF applied.                                                                          |
| `project`          | object  | `id` (v16), `name`, `createdAt` and `updatedAt` (ISO 8601; time zone becomes UTC).                                                          |
| `specializations`  | array   | Applied specializations (see v4).                                                                                                           |
| `platformRepos`    | object  | Local clone of each platform (v7; only `localPath` since v11, see below).                                                                   |
| `docRepos`         | object  | Local clone of each documents repository (v14, see "Fields of v14").                                                                        |
| `styles`           | array   | Type styles (v30, optional, never written empty): `{ id, name, type: { specId, typeId }, values }`, see "Fields of v30".                    |
| `iconPacks`        | array   | Icon packs (v30, optional, never written empty): `{ id, name, file }`, see "Fields of v30".                                                 |
| `pages`            | array   | The project's pages (v21, at least one): `id` and `name` (see "Fields of v21"). Absent reads as `[]`, which the repair turns into one page. |
| `drawingMode`      | object  | The project's drawing mode (v18; a map axis → entry since v24, optional, see "Fields of v24").                                              |
| `direction`        | string  | The project's reading direction (v20, optional, see "Fields of v20").                                                                       |
| `layers`           | array   | Layers, **global** (they apply to all containers), in display order.                                                                        |
| `containers`       | array   | The project's containers (v12; formerly `images`).                                                                                          |
| `markings`         | array   | Rectangular markings (of a container or of the canvas, v13).                                                                                |
| `arrows`           | array   | Arrows (v13): markings that point, linking two markings.                                                                                    |
| `perspectives`     | array   | "For everyone" perspectives (v16, see "Fields of v16").                                                                                     |
| `arrivals`         | array   | "Came from…" marks of the Full perspective (v16, see "Fields of v16").                                                                      |
| `annotations`      | array   | Annotations (free or typed).                                                                                                                |

**`layers[]`**: `id`; `name` (non-empty); `color`; `icon` (optional, v33; see "Fields of v33"); `spec` (`null` or `{ specId, layerId }`).

**`containers[]`** (v12; until v11 the collection was called `images`): `id`; `name` (`string` or `null`); `file` (relative path, e.g. `images/home.webp`, unique
in the project; `null` in the container without a file, v10: see below); `width` and `height` (whole pixels, with the EXIF orientation already applied);
`placement` (`{ x, y, scale }` — the image's position and scale on the canvas, for the interface only);
`parentId` (v13: `null` or the canvas marking that wraps the container, computed by the app; see below);
`pageId` (v21: the page the container lives on; see "Fields of v21 (pages)");
`markingColor` (`null` or color); `locked` (boolean, v5: see below); `source` (`null` or source, v8:
see below); `background` (`null`, a `#RRGGBB` color or, since v24, `{ "$token": "<name>" }`; v10: the background of the container without a file; see "Fields of v24");
`drawingMode` (v18, optional: the drawing mode that the container pins, a map axis → entry since v24; see "Fields of v18" and "Fields of v24"); `direction` (v20, optional: the reading direction that the container pins, `ltr` or `rtl`; see "Fields of v20"); `density` (v19, optional: image pixels per component unit; see "Fields of v19"). `classes` (v23, optional: the container classes the container is in, a map `set id → class id` of the chosen sets; see "Fields of v23"). `variantGroup` (v26, optional: the group of containers that are variants of the same screen; see "Fields of v26"). `mirrorOf` (v36, optional, only on a mirror: the id of the original container; see "Fields of v36 (mirror containers)").

**`markings[]`**: `id`; `containerId` (v12; formerly `imageId`; `null` in the canvas marking, v13); `parentId` (parent marking or `null`;
computed by the app since v13, stored for a materialized marking since v27); `slot` (v27, optional: the slot of the parent that holds the marking; see "Fields of v27"); `pageId` (v21: the page of a canvas marking; `null` inside a container); `name` (`string` or `null`);
`rect` (`{ x, y, width, height }`, **whole pixels of the container's original image**, `x`/`y` ≥ 0; in the canvas marking,
**whole canvas units**, `x`/`y` may be negative);
`needsReview` (boolean, for the interface only); `locked` (boolean, v5: see below); `floating` (boolean, v13: see below); `decorative` (boolean, v25, optional: see "Fields of v25"); `align`, `justify`, `weight`, `weightFill`, `span` (v34 and v35, optional: see "Fields of v34" and "Fields of v35");
`source` (`null` or source, v8: see below); `anchor` (v20, optional: the anchor; `align` has the corner values since v22; see "Fields of v20" and "Fields of v22");
`created` and `edited` (v31, optional: who created the marking and who last changed its content, each with the date; absent when unknown, never `null`; see "Fields of v31").

**`arrows[]`** (v13): `id` (in the same space as the markings' ids); `from` and `to` (marking ids, different); `fromSide` and `toSide`
(`top`, `right`, `bottom`, `left` or `null`); `points` (waypoints of the route); `style` (`straight`, `curve` or `elbow`);
`name` (`string` or `null`); `locked` (boolean); `created` and `edited` (v31, optional, as on a marking). See "Fields of v13 (arrows)" and "Fields of v31".

**`perspectives[]`** (v16): `id`; `name`; `items` (`{ root, x, y }`); `arrows` (v28, optional: `{ arrow, fromSide, toSide, points, style }`, the perspective's own layout of an arrow). **`arrivals[]`** (v16): `{ root, from, fromName }`.
See "Fields of v16 (perspectives)", "Fields of v28 (arrow layout per perspective)" and "Fields of v29 (perspectives without layers)".

**`annotations[]`**: `id`; `markingId` (the id of a marking **or of an arrow**, v13); `layerId`; `name` (`string` or `null`);
`parentAnnotationId`; `parentRole` (v14: the role in the owner, `string` or `null`; see "Fields of v14"); `type`, `values` and `entries` (see v4). Free: `type` and `values` are `null`.
Typed: both filled in and `entries` empty. `style` (v30, optional): the id of a type style of the annotation's own type; absent when none, `null` is never written.

## Validity rules

A file only opens if it passes the rules below (`validateProject` in `src/model/`); otherwise, the app
lists the problems and repairs what has a mechanical repair (see "Inconsistent files"), without changing the
file on read.

- Unique ids in each collection; unique `file` among the images that have a file; unique `file` of the specializations.
- Decorative marking (v25): a marking is never both `decorative` and `floating` (`decorative-floating`), and no marking or container has a decorative one as parent (`parent-decorative`; for a container, `container-parent-not-canvas`).
- Container (v12): `file` is `null` if, and only if, `background` is a color or, since v24, a token (`{ "$token": "brand-surface" }`) (`container-content`). A container with a file keeps `background: null` (`container-has-file`). A mirror (v36) is the one exception: it stores `file: null` and `background: null`.
- Mirror container (v36): `mirrorOf` names an existing container (`mirror-missing`) other than itself (`mirror-self`) that is not a mirror (`mirror-of-mirror`); the mirror has no `file` and no `background` (`mirror-content`), no `variantGroup` (`mirror-variant`), and the original's `width`, `height`, `density`, `direction`, `drawingMode` and `classes` (`mirror-settings`). See "Fields of v36 (mirror containers)".
- Slot (v27): a `slot` is only on a materialized marking whose parent is a materialized marking (`slot-without-parent` otherwise: on an observation marking, on a loose one, or on one whose parent is an observation marking).
- Every marking has a null `containerId` (canvas marking, v13) or one of an existing container; `parentId`, if any, is an existing marking.
- `rect`: integers, width and height **≥ 1 px** (on opening, any marking is valid from 1 px; below that it is `rect-too-small`; gestures and MCP require 8 px on a regular marking, see "Fields of v18"); in the container marking, **entirely inside** the image (`0 ≤ x`,
  `x + width ≤ image width`; same for `y`), except a **laid-out child** (stage #5491, schema 34): a materialized marking whose stored parent is a materialized marking of the same container may lie past the image's edge, at its real layout position, with no `rect-out-of-image` (an observation marking never does); in the canvas marking, no position limit.
- The parent marking is **in the same space** (the same container, or the canvas) and **contains** the child's `rect`. There are no cycles.
- Containment (v13): see "Fields of v13 (containment)"; the container's `parentId` and the floating marking have rules of their own.
- Images **do not overlap** on the canvas of their page (`placement` × size × scale); images on different pages never compete for space.
- Pages (v21): there is at least one page (`pages-empty`; a file without the `pages` key reads as an empty list and is repaired the same way), names are unique ignoring case and the spaces at the ends (`page-duplicate-name`), every container is on an existing page (`page-required`, `page-missing`), a canvas marking has one too and a marking inside a container has none; no parent and no arrow crosses pages (`page-parent-mismatch`, `arrow-cross-page`). See "Fields of v21 (pages)".
- Every annotation points to an existing marking (or arrow, v13) and an existing layer.
- Anchor (v20): `anchor.to` is an existing marking in the **same space**, different from the marking itself and with no cycle
  (`anchor-missing`, `anchor-self`, `anchor-other-space`, `anchor-cycle`); see "Fields of v20".
- Arrow (v13): `from` and `to` are existing markings (neither another arrow nor a container) and different
  (`arrow-endpoint-missing`, `arrow-self`); its id does not repeat that of a marking or of another arrow
  (`duplicate-id`). Nothing else is an invariant: two identical arrows are allowed.
- Perspective and arrival (v16): see "Fields of v16 (perspectives)" (`perspective-*`, `arrival-*` and the `duplicate-id` between perspectives).
- Type styles (v30): style `id` unique; `name` trimmed, non-empty and unique per type ignoring case; `values` holds only fields of the style's type, never a `ref` field, and each `table` row carries a `_id`. An annotation's `style` names a style of its own type, otherwise the repair drops the link. A style whose type no applied specialization declares is kept and inert; a value its field now refuses is kept and ignored by the resolution (`get_project` and the configuration window flag them `orphan`/`invalidValues`; the problem report has no line for them). See "Fields of v30".
- Icon packs (v30): `id` matches `^[a-z0-9][a-z0-9-]*$` and is unique; `name` is non-empty and unique ignoring case; `file` is exactly `icons/<id>.json`.
- Pairs (`entries`): key non-empty (after `trim`) and unique within the annotation; pair ids unique in the project.
- `table` rows: `_id` unique in the whole tree of the field (stage #4119): a row of a nested `table` column (`formatVersion` 34) is a row of the field's tree, so its `_id` differs from every other row's of the same field, at any level (`duplicate-row-id`, read by shape: a nested list is walked even when its type is gone). Two different fields may repeat an `_id`.
- An `object` value (stage #4557, `formatVersion` 35): a nested JSON object stored under the field's key (a column's key inside a row), with the inner keys of the declared `fields`; an absent or `null` object reads as `{}`, and a value that is not an object is `invalid-value` at its path. `_id` stays unique in the whole tree of the top-level field **through objects**: a table inside an object, or inside an object cell of a row, belongs to that tree (`duplicate-row-id`). A hidden subfield (its `visibleWhen`, or an enclosing object's, does not hold) keeps its value and is never a pending item; a required one is pending only while it shows. A pending item inside an object names the dotted path (`key: "variant.url"`); inside a row it names the top-level table, the row and the dotted column (`column: "price.amount"`). The stored value needs no schema change (`SCHEMA_VERSION` 30).
- `source` (v8): `null` or `{ system, id, url }`, with `system` and `id` non-empty strings and `url` a string or
  `null` (all three keys present).
- `platformRepos` (v11): keys in the format `[a-z0-9-]+`; each value with `localPath` (string). An
  unknown key in the input (the old `urlTemplate`) is discarded on read. Configuration of a platform
  that no specialization declares does not prevent opening.
- `docRepos` (v14): keys in the format `[a-z0-9-]+`; each value with `localPath` (non-empty string). An entry
  without `localPath` is dropped on read, and any other key in the input is discarded. The id of a repository that no
  specialization declares does not prevent opening, and removing the specialization does not delete the entry.
- Link role (v14): a non-null `parentRole` is a non-empty string (`empty-role`) and requires a non-null `parentAnnotationId`
  (`role-without-owner`). A role that the owner does not offer, or missing on an owner with `childRoles`, does **not**
  prevent opening: it becomes a pending item (`unknown-role`, `missing-role`).
- "Owner" annotation (`parentAnnotationId`): exists, is in the **same marking**, and the chain has no cycles. The
  **free** one only has an owner in **another layer**; the **typed** one may have an owner in the **same layer** when the owner's
  type accepts it (v15, see "Fields of v15").

Specialization rules (empty required field, incompatible type, broken reference,
`allowedChildren`…) do **not** prevent opening: they become **pending items** (see below).

### Inconsistent files

A file that violates the rules above (edited by hand, generated by another tool) does not open directly: the app
shows the **exact list** of problems (rule, item type, id and name), with **Copy**.

When all the problems have an unambiguous mechanical repair (`repairProject` in `src/model/repair.ts`), the
dialog offers **Repair and open**:

| Problem                                                                                                                                                                        | Repair                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pair with an `id` already used (in another annotation or in the same one)                                                                                                      | The first keeps the id; the others get a new id.                                                                                                                |
| `rect` outside the image                                                                                                                                                       | Clipped to the image bounds; if no area is left, the marking is removed.                                                                                        |
| Marking of a nonexistent image                                                                                                                                                 | Removed.                                                                                                                                                        |
| `icon` on a specialization layer (v33)                                                                                                                                         | Cleared (`icon-cleared`).                                                                                                                                       |
| Mirror whose original does not exist (`mirror-missing`) or that mirrors itself (`mirror-self`) (v36)                                                                           | `mirrorOf` is removed; the container keeps its markings and its file, if it has one (`background: null`), or else gets a background (`#FFFFFF` if it had none). |
| Mirror of a mirror (`mirror-of-mirror`, v36)                                                                                                                                   | Points to the container at the end of the chain; in a cycle, `mirrorOf` is removed, as above.                                                                   |
| Mirror with a `file` or a `background` (`mirror-content`, v36)                                                                                                                 | Both become `null`; the file stays on disk.                                                                                                                     |
| Mirror whose size or settings differ from the original's (`mirror-settings`, v36)                                                                                              | The original's are copied (an absent one is removed); a marking left outside the new size follows the `rect` repair above.                                      |
| Mirror in a variant group (`mirror-variant`, v36)                                                                                                                              | The mirror leaves the group; a group left with one container is dropped too.                                                                                    |
| Arrow with a nonexistent endpoint (or that is another arrow) or linked to itself (v13)                                                                                         | Removed, with its annotations (in the next round).                                                                                                              |
| Annotation of a nonexistent marking or layer                                                                                                                                   | Removed, with the annotations it owns (`parentAnnotationId`).                                                                                                   |
| Nonexistent `parentId` or cycle in the marking hierarchy                                                                                                                       | The marking (in a cycle, each one in the cycle) becomes a root of its space.                                                                                    |
| Floating marking inside a container or with a parent (v13)                                                                                                                     | Goes to the canvas, with the `rect` converted, and is left without a parent.                                                                                    |
| Parent of a floating marking; container parent that is nonexistent, not on the canvas or that does not contain it (v13)                                                        | The `parentId` becomes `null`.                                                                                                                                  |
| Parent of a decorative marking, or a container whose parent is decorative (v25)                                                                                                | The `parentId` becomes `null`; the next geometry operation settles it.                                                                                          |
| `slot` on an observation marking, on a loose one, or on one whose parent is an observation marking (v27)                                                                       | The `slot` is removed (the repair reports `slot-cleared`).                                                                                                      |
| Marking that is both decorative and floating (v25)                                                                                                                             | `decorative` is turned off (the repair reports `decorative-cleared`).                                                                                           |
| Overlapping images                                                                                                                                                             | The one with the higher index goes to the right of the earlier ones' box.                                                                                       |
| Perspective with a root item that is nonexistent, not a root or repeated (v16)                                                                                                 | The item (the second, if repeated) leaves the perspective.                                                                                                      |
| Perspective with a repeated `id` (v16)                                                                                                                                         | The first keeps the id; the others get a new id.                                                                                                                |
| Perspective with a repeated name (v16)                                                                                                                                         | The first keeps the name; the others get " (2)", " (3)"…                                                                                                        |
| Arrival of a root that is nonexistent, not a root or repeated (v16)                                                                                                            | Removed (the second, if repeated).                                                                                                                              |
| Anchor with a target that is nonexistent, itself, in another space or in a cycle (v20)                                                                                         | The marking stays where it is, with `anchor: null` (in a cycle, each one in the cycle).                                                                         |
| No page (also an absent `pages` key, read as `[]`), a container or canvas marking without a page or on one that does not exist, `pageId` on a marking inside a container (v21) | A page is created ("Page 1"); the item goes to the first page; the `pageId` becomes `null`.                                                                     |
| Parent on another page (v21)                                                                                                                                                   | The item becomes a root of its page.                                                                                                                            |
| Arrow between markings of different pages (v21)                                                                                                                                | Removed, with its annotations (the only repair that deletes; it is listed).                                                                                     |
| Repeated page name (v21)                                                                                                                                                       | The first keeps the name; the others get " (2)", " (3)"…                                                                                                        |

A repair may expose another (the removed marking leaves its annotations without a marking and its children without a parent):
each round resolves what the previous one exposed. Any other problem (repeated id of an image, marking,
annotation, layer or specialization; repeated file; `rect` too small; child outside the parent; parent in
another image; owner annotation problems; empty or repeated key; repeated `_id` in `table`)
leaves the file **rejected**: the dialog only lists and closes. Fix the file by hand (or restore a copy)
and open it again.

Reading never writes. When repairing, the project opens repaired in memory; the original goes to
`backups/mapping.v<version>.<YYYYMMDD-HHMMSS>.json` and the repaired one to `mapping.json` only on the **first
write**, as in migration. The name is the same as the migration backup's (a repaired v11 becomes
`mapping.v11.<date>.json`): to find out the reason, compare the date with the error log (**Settings** › **About** › **Copy**) or the content
with the current `mapping.json`. The repair summary appears in the editor's notice and in the error log. The MCP
server keeps rejecting the file (reading never writes), with the same list of problems in the response.

Dates (`createdAt`, `updatedAt`) with a time zone (`2026-10-01T09:30:00-03:00`, from another tool) are accepted
and written in UTC (`2026-10-01T12:30:00.000Z`).

## Fields of v2 and v3 (historical record)

The `annotations[].inherit` field (v2) was removed in v13 (see "Fields of v13"); below, what v2 and v3 introduced.

- `containers[].name`: optional label (`null` = use the file name). Changing it does not rename the file.
- `containers[].markingColor` (v3): `#RRGGBB` color of the border of the image's markings, or `null` (neutral theme color). It only affects the interface, not the crop.
- `annotations[].inherit` (v2, **removed in v13**): marked the annotation as valid for the marking's descendants.
- `annotations[].parentAnnotationId`: "owner" annotation (or `null`).
  - the owner is in the **same marking**; until v14 it was always in **another layer** (v15 allows the same layer for the typed annotation, see "Fields of v15");
  - there are no cycles (the chain may cross several layers).
- `placement` and `needsReview` only matter to the interface; `placement` does not affect the crop.

An annotation is valid only for its own marking; a child marking's context comes from the path (`parentId`),
not from inherited annotations.

## Fields of v4 (specializations)

A **specialization** is a JSON file that defines layers and annotation types (format in
[`SPEC-FORMAT.md`](SPEC-FORMAT.md)). When applied, it is **copied** to `specs/<id>.json`:
the project becomes self-contained and whoever reads it understands the meaning of the layers and keys.

- `specializations[]`: `{ "id", "version", "file" }` of each applied specialization. `file` is the
  path of the copy (`specs/sdui.json`) or, in a library package, that of the specialization file
  **inside the folder** (`specs/material3/material3.spec.json`).
- **Folder `specs/<id>/` (the library's package, `formatVersion` 4).** Applying the specialization
  from a folder (or zip) **copies the whole folder** to `specs/<id>/` (`<id>` cleaned for a folder
  name, with a `-2`… suffix if it collides): the specialization file, `components/`, `docs/`,
  `examples/` and `fonts/`, with the relative paths that the specialization cites. The bytes are
  preserved (fonts are binary); in the exported zip the folder goes as is. Only the specialization
  file is read into the in-memory project (the `file` above); the other files are not
  part of the state nor of undo: the app reads them when it needs to (validate on open, draw).
  Updating the version rewrites the whole folder (what the new version lacks goes away); removing the
  specialization deletes the folder; undoing either one restores the files. An incomplete package
  (a cited file is missing) does not prevent opening the project: it appears as a library problem in the
  problem report (**Settings** › **About** › **Copy**). The `mapping.json` schema does not change: v1 to v3 remain `specs/<id>.json`.
- `layers[].spec`: `null` (free layer) or `{ "specId", "layerId" }`, the source layer in the
  specialization. Specialization layers only have **typed** annotations of it.
- `annotations[].type`: `null` (**free** annotation) or `{ "specId", "typeId" }` (**typed** annotation).
- `annotations[].values`: `null` in the free one; in the typed one, an object with the values by the field's `key`,
  in **native JSON**:
  - `string` and `enum`: text; `number`: number; `date`: ISO text `YYYY-MM-DD`;
  - `table`: array of rows; each row has the column keys and an internal id `_id`; a nested `table` column (`formatVersion` 34) holds its own array of rows, the same shape;
  - `ref`: reference object (below);
  - empty field: `null` (or absent); empty `table`: `[]` (`null` is valid too).
- `annotations[].entries`: pairs of the free annotation; always `[]` in the typed one. Each pair has an `id`.
- The label of a typed annotation is the `name`; if empty, the value of the type's `labelField` field;
  if empty, the type's name. E.g.: a Class with `name: "Contact"` appears as `Contact`.

Typed annotation (Class of the `data-model` specialization):

```json
{
  "id": "A2",
  "markingId": "M-form",
  "layerId": "L3",
  "name": null,
  "parentAnnotationId": null,
  "type": { "specId": "data-model", "typeId": "class" },
  "values": {
    "name": "Contact",
    "description": null,
    "version": 1,
    "reviewedAt": "2026-10-02",
    "attributes": [
      {
        "_id": "R1",
        "name": "email",
        "type": "String",
        "required": "yes",
        "example": null
      }
    ]
  },
  "entries": []
}
```

## Fields of v6 (revision)

`revision` (integer ≥ 0, required, right after `schemaVersion`) counts the file's writes. Whoever
writes (the app or the MCP server) rereads the file first, checks that the `revision` on disk is the one it loaded, and
writes `revision + 1`; if it is another, someone changed `mapping.json` from outside and the write is refused or
confirmed by the user. Whoever edits the file by hand does not need to touch the field, but the value only goes up
when the app or the MCP write; the app notices a hand edit by the content (and by the file's date), not only
by the `revision`. The `src/model/` operations do not change the `revision`: it belongs to the file, not to the content
(the app keeps it in the session and increments it on each write). A file without the field (v5) is worth `0`, as in
migration.

## Fields of v5 (lock)

`containers[].locked` and `markings[].locked` (`true`/`false`, required) protect already-reviewed items
from accidental changes. Whoever **reads** the file (an agent that crops the image) may ignore them:
the lock does not change the meaning of the data, only what the app lets be **changed**.

- The lock applies to **direct manipulation of the locked item itself**: it **cannot be moved,
  resized or deleted**. Selection remains free, and name, parent, annotations and "Confirm position"
  remain editable.
- Locking a marking **locks the geometry of its descendants** (move and resize), without changing their
  `locked`: unlocking the parent frees them all. Deleting a loose descendant remains allowed.
- A locked descendant **never blocks the parent**. Moving the parent **carries along** the locked descendants,
  keeping the relative position (the parent and the descendants move by the same offset); resizing the
  parent does not move the children. Deleting the parent (or an image) with locked descendants is allowed: they are
  deleted along with it, and the confirmation reports **how many locked items** will be deleted. Only the
  locked marking (or image) itself blocks deletion.
- Locked image: it cannot be moved or resized on the canvas. Its markings follow their own
  rule (coordinates are in image pixels, so moving the image does not change them). Replacing the file
  with another of a **different size** (which rescales the markings) is blocked if the image or any
  of its markings is locked; repointing a file of the same size is free.
- Creating new markings inside a locked parent or image remains allowed, and their `locked`
  starts as `false`.
- "Lock all markings in this image" changes the `locked` of all the image's markings at once
  (one undo entry). Locking and unlocking go into undo.
- Items that arrive from another tool (stage 4) come in through reviewed **change proposals**
  ([`PROPOSAL-FORMAT.md`](PROPOSAL-FORMAT.md)); accepting in a review a geometry change or the
  removal of a locked item is allowed (with a warning), and the lock stays on afterwards.

The rules live in `src/model/locks.ts` (`canEditMarkingGeometry`, `canDeleteMarking`,
`canEditImagePlacement`, `canDeleteImage`, `canReplaceImage`); model operations throw the
`locked` error if someone tries to bypass them.

### Stable ids

The ids of pairs (`entries[].id`) and rows (`_id`) are UUIDs that **do not change** when the key or the
values are edited. References rely on them. They are unique: pair ids across the whole project and row ids
within the table.

### References (`ref`)

The value of a `ref` field (or of a `ref` column cell) points to a tuple, row, field or
annotation of **another** annotation, in any marking or container of the project. There are four formats (the fourth
is from v17):

| Target                  | Value                                | Label           |
| ----------------------- | ------------------------------------ | --------------- |
| Free annotation pair    | `{ "annotationId", "entryId" }`      | `User.name`     |
| `table` row with a tag  | `{ "annotationId", "key", "rowId" }` | `Contact.email` |
| Simple field with a tag | `{ "annotationId", "key" }`          | `Contact.name`  |
| Whole annotation (v17)  | `{ "annotationId" }`                 | `Order 4`       |

The fourth format is only the `annotationId`, without `key`, `entryId` or `rowId`; any other combination of
keys is not a reference.

**How to resolve a reference** (step by step):

1. Find in `annotations` the annotation with `id` equal to `annotationId`. If it does not exist, the
   reference is **broken**.
2. If the value is only `annotationId` (whole annotation, v17): the target is the annotation itself, which must be
   **typed** to be accepted; the label is the instance's: `name`, else the value of the type's `labelField`,
   else the type's name.
   If the value has `entryId`: look in the `entries` of that (free) annotation for the pair with that `id`.
   The target is the pair; the label is `<annotation label>.<pair key>`.
3. If it has `key` and `rowId`: in `values[key]` (an array), find the row with `_id` equal to
   `rowId`, searching the field's whole tree (a row of a nested `table` column too: `_id` is unique in it, so the
   reference keeps the same three keys at any level). The label uses the value of the column indicated by `rowLabel` in
   the row's **own** table (the field's, or the nested column's), and an unlabeled row is `#<position>` in its own table.
4. If it has only `key`: the target is the `values[key]` field of the typed annotation; the label uses the field's
   `label` (or the `key`). The `key` may be a dotted path through objects (`form.fieldName`, stage #4557): the target is
   the subfield, which must carry `tags` to be accepted; an object is never a target as a whole. A `rowId` still names
   the top-level field's `key`, even for a row of a table inside an object.
5. To know whether the target is **accepted**, compare with the source field's `accepts`: a free pair is only
   valid with `"free": true`; a row or field must have, in the specialization, one of the
   tags (`tags`) in `accepts.tags` (a row: the tags of its own table, so a nested table with `tags` makes its rows targets); a whole annotation must be typed, of the **same
   specialization** as the source annotation, and of a type covered by `accepts.annotations` (type ids and
   `{ layer, groups? }` clauses, resolved like `allowedChildren`). Never the source annotation
   itself. A field's accepted targets are the union of `tags`, `free` and `annotations`.

Deleting the target **does not delete** the reference: it stays in the file and becomes broken.

Deleting the target's type (`remove-type` migration) deletes its annotations, and the `ref`s that pointed to
them count as broken. The `{ "annotationId" }` value does not change with `rename-type` or `rename-field`.

In TypeScript code, `src/model/` offers `resolveRef`, `refLabel`, `findRefTargets` (targets accepted
by a field) and `getBacklinks` (who points to an annotation). In the `backlinks`, the reference keeps the
whole `ref`: the consumer tells the whole annotation by the absence of `key`, `entryId` and `rowId`.

### Pending items

The "incomplete" state **is not written**: it is computed from the project and the copies in `specs/`
(`getAnnotationIssues` in `src/model/`). Reasons: empty required field (including a required
column in a row), value incompatible with the type, nonexistent option, key outside the type,
nonexistent type, annotation outside its type's layer, missing owner (`requiresOwner`), owner of a
type not allowed (`allowedChildren`), broken reference and target not accepted. None of them prevents
opening the project.

## Fields of v7 (repositories per platform)

> **History:** in v11 the `urlTemplate` left the project: the repository address moved to the
> specialization and the project keeps only the `localPath`. See "Fields of v11".

v7 linked the mapping to the code of the platforms that the specializations declare
([`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Platforms and code"): the specialization says how to create an
instance of each type (`code`, with the `symbol` and the file that defines it, `path`) and the project kept
**where the repository was** for each platform (`platformRepos`), with a `urlTemplate` and a `localPath`.
Until v8 there was also the `codeRef` field (the place in the solution where the instance was written), which was removed
in v9 (see "Fields of v9").

## Fields of v8 (external source)

`containers[].source` and `markings[].source` hold the **identity of the item in an external system**, so that
a re-export recognizes the same elements (e.g. the same container or the same component exported again
from a design tool) and proposes only what changed.

```json
"source": { "system": "design-tool", "id": "12:34", "url": "https://design.example/file/abc?node=12-34" }
```

| Field    | Type             | Description                                                           |
| -------- | ---------------- | --------------------------------------------------------------------- |
| `system` | string           | Source system (free text, non-empty). The core does not interpret it. |
| `id`     | string           | Id of the element in the source system (non-empty).                   |
| `url`    | string or `null` | Address of the element at the source, if any.                         |

- `null` = item without a source (created by hand). The source does not change the meaning of the data or the lock.
- The format does not require unique sources: the search (`findBySource(project, system, id)` in `src/model/`)
  returns all the images and markings with the same source, images first.
- Whoever assigns the source is whoever imports (an agent, through a proposal); the app shows and preserves it.

Deleting the target's type (`remove-type` migration) deletes its annotations, and the `ref`s that pointed to
them count as broken. The `{ "annotationId" }` value does not change with `rename-type` or `rename-field`.

In TypeScript code, `src/model/` offers `resolveRef`, `refLabel`, `findRefTargets` (targets accepted
by a field) and `getBacklinks` (who points to an annotation). In the `backlinks`, the reference keeps the
whole `ref`: the consumer tells the whole annotation by the absence of `key`, `entryId` and `rowId`.

### Pending items

The "incomplete" state **is not written**: it is computed from the project and the copies in `specs/`
(`getAnnotationIssues` in `src/model/`). Reasons: empty required field (including a required
column in a row), value incompatible with the type, nonexistent option, key outside the type,
nonexistent type, annotation outside its type's layer, missing owner (`requiresOwner`), owner of a
type not allowed (`allowedChildren`), broken reference and target not accepted. None of them prevents
opening the project.

## Fields of v7 (repositories per platform)

> **History:** in v11 the `urlTemplate` left the project: the repository address moved to the
> specialization and the project keeps only the `localPath`. See "Fields of v11".

v7 linked the mapping to the code of the platforms that the specializations declare
([`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Platforms and code"): the specialization says how to create an
instance of each type (`code`, with the `symbol` and the file that defines it, `path`) and the project kept
**where the repository was** for each platform (`platformRepos`), with a `urlTemplate` and a `localPath`.
Until v8 there was also the `codeRef` field (the place in the solution where the instance was written), which was removed
in v9 (see "Fields of v9").

## Fields of v8 (external source)

`containers[].source` and `markings[].source` hold the **identity of the item in an external system**, so that
a re-export recognizes the same elements (e.g. the same container or the same component exported again
from a design tool) and proposes only what changed.

```json
"source": { "system": "design-tool", "id": "12:34", "url": "https://design.example/file/abc?node=12-34" }
```

| Field    | Type             | Description                                                           |
| -------- | ---------------- | --------------------------------------------------------------------- |
| `system` | string           | Source system (free text, non-empty). The core does not interpret it. |
| `id`     | string           | Id of the element in the source system (non-empty).                   |
| `url`    | string or `null` | Address of the element at the source, if any.                         |

- `null` = item without a source (created by hand). The source does not change the meaning of the data or the lock.
- The format does not require unique sources: the search (`findBySource(project, system, id)` in `src/model/`)
  returns all the images and markings with the same source, images first.
- Whoever assigns the source is whoever imports (an agent, through a proposal); the app shows and preserves it.

## How an agent reads `mapping.json`

1. **Marking crop**: `rect` in pixels of the image in `containers[].file` (EXIF orientation applied).
   The canvas marking (`containerId` null) has no crop: its `rect` is in canvas units.
   **Containment**: who is inside whom already comes written in `parentId` (of the marking and of the container).
   Group by `parentId`; **do not compute intersections or choose a parent by geometry**, and do not write `parentId`
   by hand: the app recomputes it from the rectangles (see "Fields of v13 (containment)").
2. **Own annotations**: `annotations` with the marking's `markingId`, grouped by `layerId`.
3. **Structure**: annotations with `parentAnnotationId` form a tree; the layer name of the
   linked annotation is the property name in the owner. E.g.: `Button.Eventos = [onClick, onLongPress]`.
4. **Meaning**: in a typed annotation, read the type in `specs/<file>.json` (layer
   `layers[].id == layer.spec.layerId`, type `annotationTypes[].id == type.typeId`). The fields
   (`fields`) give the `label`, the type and the description of each `values` key.
5. **References**: `ref` fields in `values` point to other annotations (see above).
6. **Instantiation code**: the type's `code` says how to create an instance of it on each platform
   (`symbol` is what you call, `path` is the file that defines it, `params`, `values` and `notes` say how to
   pass the fields; [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Platforms and code"). The file of each `symbol`
   is in the platform's `repo`, **in the type's specialization**: build the URL with the `repo`'s `urlTemplate`
   (see "Fields of v11") or, if the project gives the local clone in `platformRepos[platform].localPath`,
   join the `localPath` and the `path` (relative to the project folder). Read the file to learn the signature and
   write the call in the solution. To go from code to mapping, look for the types whose `path` equals the
   file or ends with it by whole segments (`DSButton.kt` matches `app/…/DSButton.kt`,
   `Button.kt` does not) or whose `symbol` is equal, and then the annotations of those types. The mapping stores
   nothing about the solution.

In TypeScript code, `src/model/` offers `getLinkedAnnotations(project, annotationId)` and, for code, `codeLink`, `codeLocalPath`,
`findByCode` and `codeBlueprint`.

**Mirror containers** (v36): a container with `mirrorOf` has `file: null`, so a reader that does not know mirrors sees an empty container without a file with markings on it. Read its content in the original (`containers[].id == mirrorOf`): the original's `file` (or `background`) and markings, then the mirror's own markings on top. The mirrored content is not repeated in the mirror, so its annotations and code are read once, in the original.

## Fields of v9 (no code field)

v9 adds no fields: it removes from the format the specializations' `codeRef` field (the place in the
solution where the instance was written, a list of `{ _id, platform, path, symbol, line }` entries in
`values`). The mapping and the specialization store only what helps to **instantiate** the types (the types'
`code`), never where the instance ended up.

- **Migration v8 → v9**: the values of the `codeRef` fields are removed from `values`. Each field's type comes from the
  **copy of the applied specialization** (`specs/<id>.json`): the migration reads the copy (raw, unvalidated) and
  discards, in the annotations of its types, only the keys that it declares with `"type": "codeRef"`. A key
  of the same name in another type is not touched. The rest of the project does not change; a v8 without `codeRef` only changes
  version.
- **Without the copy** (missing, unreadable JSON or of another specialization) there is no way to know which keys
  were `codeRef`, and the migration does not guess from the shape of the value: the values stay. With the copy
  back, they appear as "key that does not exist in the type" (`unknown-field`), like any field that
  left a type.
- **Copies in `specs/`**: a `codeRef` field in the copy is read and ignored (it leaves the type, with a warning on
  import); the app does not rewrite the copy just for that, so it keeps the field until the next
  update of the specialization.
- **Old proposals**: a `values.<field>` change on a field that no longer exists in the type does not fit the
  project (`field-mismatch`, see [`PROPOSAL-FORMAT.md`](PROPOSAL-FORMAT.md)): accepted, it blocks
  "Apply"; the Proposed view leaves it out. The reviewer rejects it and the agent resends without it.

## Fields of v10 (container without a file)

> This section describes v10 with the names of the time (`images[]`, `blank-background`, `blank-image`); in v12 the
> collection is `containers[]` and the invariant is `container-content` (see "Fields of v12").

v10 allows an image **without a file**, the **container** without a file: an area
with a size and background color where components are marked and drawn, with no photo underneath. **Container** is the name
that the interface, the MCP and the documentation give to the canvas's top-level object (with a photo or without); `mapping.json`
writes it in `images[]` (in v12, `containers[]`) and the letter `i` in the `mapping://<project>/i/<code>` references is the container. In `images[]`:

- `file: null` and `background: "#RRGGBB"` (uppercase color); `width` and `height` integers from 1 to 20000
  (`MAX_BLANK_SIZE`). There is no file in `images/`, nor in the exported zip, nor a bitmap: the container is drawn
  by the app. An image with a file has `background: null`.
- **Invariant `blank-background`** (today `container-content`): `file === null` if, and only if, `background !== null`. The check
  for a repeated `file` (`duplicate-file`) ignores the container without a file.
- Everything else is the same as for an image: `placement` (same placement when adding, longer side of 1000
  canvas units), markings in container pixels, name (`name`; without a name the interface shows
  "Container"), `markingColor`, `locked`, `source`.
- **Editing**: the color changes freely; the size is geometry (a locked image refuses) and cannot leave
  a marking outside (`rect-out-of-image`) or make the image overlap another. It keeps the scale of the
  `placement`.
- **Does not apply** to the container without a file: replacing the file (`replace_container`/"Replace image"), "Copy crop"
  and reading the file through the MCP (`get_container_file` returns `container-without-file`; `get_marking_image` returns the region
  in the background color).
- **Proposals**: creation carries the whole image with `file: null`; the change gains the fields `background`
  (color) and `size` (`{ width, height }`), only when the image is a container without a file (see
  [`PROPOSAL-FORMAT.md`](PROPOSAL-FORMAT.md)).
- **Migration v9 → v10**: every image gets `background: null` (an existing value is preserved). Nothing
  else changes.

## Fields of v11 (local repository override)

v11 changes **where the repository** of each platform lives. The file of each `symbol` is in the **library's**
repository, and so its address moved to the specialization (`platforms[].repo`,
`formatVersion` 5; [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Platforms and code"). The project keeps only a
**local override**: where the clone of that repository is on this machine.

### Local override (`platformRepos`)

```json
"platformRepos": {
  "android": { "localPath": "../../.." },
  "bff": { "localPath": "../../../../bff" }
}
```

- The key is the platform id. Platforms with the **same id** in different specializations are the same
  platform and use the same override (the displayed name is that of the first applied specialization). The
  address, by contrast, belongs to each specialization: each declares the `repo` of its own library.
- **`localPath`**: root of the platform repository's local clone, **relative to the project folder** (e.g.
  `../../..` when the project lives in `docs/mapping/telas/` inside the app's repository). Non-empty string:
  the app does not write an empty entry, and a platform without a path is dropped from the object. Removing a specialization
  does not delete the override.
- There is no address in the project: `urlTemplate` no longer exists in `platformRepos`. An old file with
  it is read, and the field is discarded by the migration (see below).
- A platform without `localPath` is not a problem: the agent uses the address of the specialization's `repo`. The
  missing-repository warning (`missing-repo`) **was removed in v11**; what remains is the specialization's warning
  (`path-without-repo`, a platform in which some type has a `path` and that does not declare a `repo`), checked on its
  validation and on import.

### How to build the URL of a type's file

The `path` of a specialization type's `code` (`code.<platform>.path`, the file that defines the
`symbol`, relative to the root of the platform's `repo`; [`SPEC-FORMAT.md`](SPEC-FORMAT.md)):

1. Take, from the **specialization that owns the type** (the one in `type.specId`), `platforms[<platform>].repo.urlTemplate`,
   with the platform of the `code` key. Without `repo` or without `urlTemplate`, there is no link.
2. Replace `{path}` with the `path`, encoding **each segment** (`encodeURIComponent`) and keeping the `/`
   (e.g. `Minha Tela.kt` → `Minha%20Tela.kt`).
3. Remove the part from the **last `#`** on if it contains `{line}` (and not `{path}`):
   `…/{path}#L{line}` → `…/{path}`; `…#lines-{line}` → without the fragment. If `{line}` is not in a
   fragment like that (e.g. `?linha={line}`), it becomes empty.

E.g.: `https://github.com/org/app-android/blob/v3/{path}` with `path: "app/Main.kt"` gives
`…/blob/v3/app/Main.kt`. The `repo.ref` is informational and does not go into the link.

### How to find the local file

Join `localPath` and `path` with `/`: the result is relative to the **project folder** (the one with `mapping.json`).
E.g.: `localPath: "../../.."` and `path: "app/Main.kt"` → `../../../app/Main.kt`. Without `localPath`, there is no
local path.

In TypeScript code, `src/model/` offers `codeLink` (the URL, from the `urlTemplate` of the `repo` of the
specialization that owns the type), `codeLocalPath` (the path relative to the project folder, from the override),
`findByCode` (the types whose `code` points to a file or symbol, with their annotations),
`codeBlueprint` (what `get_code_hints` returns: the instantiation code of each type and, per marking,
the values to pass) and `projectPlatforms` (platforms of the applied specializations, without repeating an id, each
with the `repo`s of the specializations that declare it).

### Migration v10 → v11

- The `urlTemplate` of each `platformRepos` entry is **discarded**.
- An entry left without `localPath` (it only had `urlTemplate`, or the `localPath` was `null` or empty) is
  **removed**. One that had `localPath` keeps it, with nothing else.
- A v10 without `platformRepos` migrates without changing anything else.
- Like every migration, the original goes to `backups/mapping.v10.<YYYYMMDD-HHMMSS>.json` before the first
  save (in folder mode).
- The error log (**Settings** › **About** › **Copy**) records what was discarded (the platforms and the addresses) with the guidance:
  rewrite the specialization with `repo` (`formatVersion` 5) and update it in the project. Until then, the
  "Definition" row and the MCP do not build the link for that platform; the discarded address is in the log and in the
  backup, to copy to `repo.urlTemplate`.

## Fields of v12 (container)

v12 changes the name of the canvas's top-level object: what was the **image** becomes the **container** (an area
with or without an image file). Only the vocabulary of `mapping.json` changes; the data is the same.

- The `images` collection becomes **`containers`**, and the marking swaps `imageId` for **`containerId`**. The fields of
  each container (`id`, `name`, `file`, `width`, `height`, `placement`, `markingColor`, `locked`, `source`,
  `background`) do not change.
- `file`: `string` (path in `images/`) or `null` (container without a file). `background`: `#RRGGBB` color,
  since v24 `{ "$token": "<name>" }`, or `null`.
- **Invariant `container-content`** (formerly `blank-background`): `file === null` if, and only if,
  `background !== null`. Related errors: `container-without-file` (reading the file of a container without a
  file) and `container-has-file` (an operation only for the container without a file applied to one with a file).
- Still with the old name: the `images/` folder (it holds the image files), the letter `i` in the
  `mapping://<project>/i/<code>` references (now it is the container), the `screen` key of `origins` and, in the proposal, the
  change header (`imageId`, `entity: "image"`; see [`PROPOSAL-FORMAT.md`](PROPOSAL-FORMAT.md)). The
  marking fields inside the proposal use `containerId`; the old proposal (`imageId`) is read by converting.
- **Migration v11 → v12**: on opening, the app renames only those two keys (`images` → `containers`,
  `imageId` → `containerId` in each marking) and changes `schemaVersion` to 12. Nothing is deleted. Like every
  migration, the original goes to `backups/mapping.v11.<YYYYMMDD-HHMMSS>.json` before the first save
  (in folder mode) and the migration banner appears at the top.

| Version | What changed                                                                                                                                                      |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v9      | No code field (`codeRef`)                                                                                                                                         |
| v10     | Container without a file (`file: null`, `background`)                                                                                                             |
| v11     | `platformRepos` keeps only the `localPath`                                                                                                                        |
| v12     | `images` → `containers`, `imageId` → `containerId` (names only)                                                                                                   |
| v13     | No annotation inheritance (`annotations[].inherit` removed); canvas marking (`containerId` null), `floating`, `containers[].parentId` and the `arrows` collection |
| v14     | `annotations[].parentRole` (the role in the owner) and `docRepos` (the local clone of the documents repositories)                                                 |
| v15     | The owner can be in the same layer for the typed annotation (no new field, data unchanged)                                                                        |
| v16     | `project.id` and the `perspectives` and `arrivals` collections (the "For everyone" perspectives and the "Came from…" marks)                                       |

## Fields of v13 (no inheritance)

v13 removes annotation inheritance from the format: the `annotations[].inherit` field ("the annotation is valid for all the
marking's descendants") no longer exists. An annotation is valid **only for its own marking**. What remains:

- The link between annotations (`parentAnnotationId`, `allowedChildren`, `requiresOwner`): it is a data relation on the
  same marking.
- Inheritance of the **lock** (`lock.inherited`: a parent's lock reaches the descendants), which is a different thing.
- **Migration v12 → v13**: on opening, the app deletes `inherit` from each annotation and changes `schemaVersion` to 13.
  No annotation is lost; it just stops being valid for the child markings. Like every migration, the original goes
  to `backups/mapping.v12.<YYYYMMDD-HHMMSS>.json` before the first save (in folder mode) and the
  migration banner appears at the top.
- The error log (**Settings** › **About** › **Copy**) records which annotations had inheritance on (how many and on which markings), for whoever
  wants to repeat the information by hand (for example, by copying the annotation to the children).
- The same v13 also brings containment by geometry (the next section) and will be extended by the following
  phases of the stage.

## Fields of v13 (containment)

v13 adds to the format the **canvas marking** and **containment by geometry**: who contains whom is
decided by the tool, from the rectangles, and written to the JSON. Whoever reads the file groups by
`parentId`; never computes an intersection or chooses the parent.

**New fields**

| Where          | Field         | Type             | Description                                                                                                                           |
| -------------- | ------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `markings[]`   | `containerId` | string or `null` | `null` = **canvas marking**: belongs to no container and wraps containers and other canvas markings.                                  |
| `markings[]`   | `floating`    | boolean          | **Floating** marking (a loose note over screens): lives on the canvas, sits on top of everything and is outside the containment tree. |
| `containers[]` | `parentId`    | string or `null` | The canvas marking that wraps the container (see the rules below), or `null`. Computed by the app.                                    |

- **The marking's space.** The container marking (`containerId` filled in) has a `rect` in **pixels of the container's
  original image**, inside the image, as always, except a **laid-out child** (a materialized marking whose stored parent is a
  materialized marking of the same container, schema 34): the parent's layout places it, it may lie past the image's edge
  (a long list draws its last items below the screen), and the container clips every drawing at its edge. It keeps its container and
  its stored parent, the settle never moves it to the canvas, and neither the validation (`rect-out-of-image`) nor the repair touches it. A tree's root
  always stays inside the image. The canvas marking (`containerId: null`) has a `rect`
  in **canvas units** (the same as the containers' `placement`), integers, with `x` and `y` possibly
  **negative** and no size limit. The file's `coordinateSystem` remains `image-pixels-exif-oriented`:
  the canvas marking is the **exception**, and the image crop does not apply to it.
- **`floating`.** The floating marking always has `containerId: null` and `parentId: null`, and no other marking
  or container has a floating one as parent. It can sit on top of a screen without becoming its child.
- **`decorative`** (v25). A decorative marking is a **child** like any other, but is **never a parent**; see "Fields of v25".
- **`parentId` is derived** for an **observation** marking (the ones that are not materialized, see "Fields of v27"). No person or agent chooses it: the app recomputes it at the end of every operation
  that touches geometry (draw, move, resize, move or resize the image, delete, apply a
  proposal). Reading the file, migrating and opening do **not** recompute it. A **materialized** marking keeps the `parentId` that is stored (v27).
- **Members are not written.** The members of a marking are the markings and containers whose `parentId` is its
  `id`; derive them by grouping by `parentId`. There is no list of children in the JSON.

**Containment rules** (all over the written rectangles, one space at a time)

1. **Inside = fully contained.** A rectangle is inside another when it is entirely within it (touching the
   edge counts). Partial overlap is no relation at all; there is no tolerance in the format (the app's interaction
   has one, see `docs/ARCHITECTURE.md`).
2. **Marking's parent** (an observation marking; a materialized one keeps its stored parent, v27) = the **smallest** **non-decorative** **observation** marking in the **same space** (the same container, or the canvas) that
   contains it (a decorative marking is never a candidate, v25; a materialized marking is never a candidate, v27). In ties, **the current relation holds** and the array order only decides the new tie:
   - **Equal rectangles** (same space, same rectangle): if one is the parent of the other, it stays so, even if a
     reordering put it later in the array. Within each group of equal rectangles the order (from outside to
     inside) is total and cycle-free: it is the topological ordering of the current `parentId`s within the group (the parent before the
     child) and, among those that are free at the same time, the one that comes earlier in the array goes first. Whoever has no parent in the
     group (a new marking, or one that has just arrived at the rectangle) enters by array order: the earlier one is the outer one. A
     `parentId` in a cycle (invalid file) is broken at the one that comes earlier in the array.
   - **Parent candidates of the same area** (the smallest containing area has more than one marking): from each group of
     equal rectangles only the inner one counts; if the current parent (`parentId`) is one of them, it stays; otherwise the one that
     comes last wins (in array order, with the groups of equal rectangles in the order above).
   - Reordering siblings (the **Order** in Details, `move_marking`, the proposal's `position`) never changes parents, not even in the
     next settle.
3. **Container's parent** = the **smallest** **canvas** marking (non-floating, non-decorative, non-materialized) that contains its rectangle on the
   canvas (`placement` × size × scale; since that rectangle can be decimal, the comparison has a tiny rounding tolerance). A container inside a container does not exist. A tie follows rule 2: among candidates of the same area, the container's current `parentId` stays if it is one of them (from each group of equal rectangles only the inner one counts); otherwise the one that comes last wins.
4. **Space change.** A container marking whose rectangle, on the canvas, no longer fits in the container becomes
   a canvas marking (and the reverse, when it fits entirely in a container): the `containerId` changes and the `rect` is
   converted from one space to the other, without changing the size the person sees. Its descendants go along.
   The exception is a marking that draws a **component** (its annotation type has a component, see
   [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md), "Units and density"): it keeps its size in **component units**, so
   its `rect` is scaled by `k = (density × scale of the new space) ÷ (density × scale of the old one)` (1 on the canvas)
   instead of keeping the size on screen. The set that moves together (the markings that go from the same space to the
   same space, with their descendants) scales as a whole around its top-left corner, so a plain area keeps its text as a
   child and a multiple selection keeps its layout. A set with no component marking, or with `k` = 1, keeps the
   size on screen as before. This is a rule of the tool; the file only stores the result.
5. **Floating outside the tree.** The floating marking is never a parent or a child, of a marking or of a container. The **decorative** marking (v25) is only half outside: it has a parent like any marking, but is never one.
6. A marking has **only one parent**; groups that cross without containing one another generate no relation.

**New invariants** (they become opening errors, see "Validity rules"; the codes appear in the list of
problems): `container-parent-missing` (nonexistent container parent), `container-parent-not-canvas` (the container's parent
is not a canvas marking, or is floating or decorative), `container-outside-parent` (the container's parent
does not contain it), `floating-in-container` (floating with a container or parent) `parent-floating` (floating parent), and, since v25, `parent-decorative` (a decorative parent) and `decorative-floating` (both flags).
The old ones remain, now per space: `parent-other-image` (parent in another space) and `rect-outside-parent`.
The file is validated only by the **consistency** of the declared `parentId` (it exists, is in the right space and contains); the
choice of the smallest marking is not an invariant, and it is the app that redoes it on the next geometry operation.

**Repair** (`Repair and open`): a floating marking inside a container goes to the canvas with the `rect`
converted; a parent of a floating marking, or a container parent that is nonexistent, not on the canvas or that does not
contain it, becomes `null`. What the repair does not resolve keeps rejecting the file.

**Migration v12 → v13 and v13 of ME0.** The migration adds `floating: false` to each marking and
`parentId: null` to each container (besides deleting `inherit`). It **does not settle**: the markings' `parentId`s
stay as they were and the containers' stay `null` until the first geometry operation. A v13
`mapping.json` written before the new fields (without `floating` or `containers[].parentId`) opens without
migration, with those defaults. Every v12 project has markings only in containers, so no canvas marking
is born in the migration.

**Key order on write:** `parentId` comes after `placement` in the container; `floating` comes after
`locked` in the marking; `arrows` comes between `markings` and `annotations`.

**Where `floating` comes from: the notes library.** The floating marking is born from an annotation type with
`floating: true` (specialization `formatVersion` 7, see [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Floating type"):
when an instance of the type is added, the app writes the marking with `containerId: null`, `parentId: null` and
`floating: true`, on the canvas. The app ships a library like that embedded, the **notes** one (`libraries/notes/`, id `notes`, version 14: layer "Notes", type `note` with the fields `title`, `text` (restricted markdown), `rows` (a key-and-value table, `key` and `value`, drawn by a `repeat`), `textAfter`, `links` (a table of `label` and `address` rows that open), `noteType` (the Type: `sticky`, `card` or `compact card`) and `theme` (`light`, `dark` or `system`, on the cards), `color` (six colors, for the sticky), `accent` and `icon` (the chip and the stripe), and the number fields `width` and `height`; type `text` with `text`, `size`, `weight`, `color`, `width` (`auto` or `fixed`), `fixedWidth` (shown while `width` is `fixed`), `family` and `align`: plain text that is **not floating**, so it lives on the canvas or inside a container, by geometry, like any marking; and the three **decorative** types `frame` (an outline, solid or dashed, and an optional `fill`), `bracket` and `line`, each with `color`, `thickness`, `style`, `width` and `height`, which draw in their space and are never a parent, see `decorative` above), and **applies it by default**:

- a **new** project (folder or on this device) is born with it, with the copy in `specs/notes/` and the entry in
  `specializations[]`;
- a project opened from a schema **older than 13** gains the library on opening, in memory and without an undo entry;
  `specs/notes/` is written along with the migration backup, on the first write;
- a project that is **already v13** without it (removed by the person, or created without) stays as it is;
- a project whose notes library is still the former `notas` (any version: the types `nota`, `texto`, `moldura`, `colchete` and `linha`, the Portuguese field names, and `specs/notas/`) is updated to `notes` on opening, with its values kept. The same update runs from **Specializations › Update** and from the MCP tools with `builtin` `notes`. The former names map to the new ones: `notas` → `notes`; `nota` → `note`; `texto` → `text`; `moldura` → `frame`; `colchete` → `bracket`; `linha` → `line`; `titulo` → `title`; `linhas` → `rows` (`chave` → `key`, `valor` → `value`); `textoDepois` → `textAfter`; `cor` → `color`; `tamanho` → `size`; `peso` → `weight`; `familia` → `family`; `alinhamento` → `align`; `largura` → `width` (`auto`, `fixa` → `fixed`); `espessura` → `thickness`; `estilo` → `style` (`solido` → `solid`, `tracejado` → `dashed`); `raio` → `radius`; `fundo` → `fill`; `aberto` → `open` (`direita` → `right`, `esquerda` → `left`, `baixo` → `bottom`, `cima` → `top`); `orientacao` → `orientation`.

It is removed like any specialization (**Specializations › Remove**, deleting or converting the notes) and
does not come back when the project is reopened. Removing (deleting or converting) does not delete markings: the note's floating marking stays on the canvas, without an annotation. Whoever reads the file does not need to know this: the note is a typed annotation
(`specId` `notes`, `typeId` `note`) on a marking with `floating: true`.

## Fields of v13 (arrows)

v13 brings the **arrow**: a marking that **points**. Instead of covering an area, it links two markings and describes the
relation between them (a deep link, a fired event). The stroke belongs to the visual world; the relation and its data belong
to the marking, so the arrow **can have annotations per layer**, like any marking, and can exist without any.
It lives in its own collection, `arrows`, between `markings` and `annotations`.

```json
{
  "id": "5d1c…",
  "from": "3f2a…",
  "to": "9b7e…",
  "fromSide": null,
  "toSide": "left",
  "points": [{ "x": 480, "y": 120 }],
  "style": "curve",
  "name": "opens the profile",
  "locked": false
}
```

| Field      | Type                | Description                                                                                                                                                                         |
| ---------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | string              | Unique **among markings and arrows**: an annotation's `markingId` points to either.                                                                                                 |
| `from`     | string              | Source marking. Never another arrow or a container (to point to a screen, point to a marking of it).                                                                                |
| `to`       | string              | Destination marking, different from `from`.                                                                                                                                         |
| `fromSide` | side or `null`      | `top`, `right`, `bottom` or `left`: the side of the source where the arrow attaches. `null` = automatic (the side facing the next point).                                           |
| `toSide`   | side or `null`      | The same, at the destination.                                                                                                                                                       |
| `points`   | array of `{ x, y }` | Waypoints, **the person's only** (no agent or proposal writes them). `[]` = the default route, side to side. Space derived from the two endpoints (below).                          |
| `style`    | string              | `straight`, `curve` (the default) or `elbow`. Straight and curve use the same points; the curve is just a smoothing of the drawing.                                                 |
| `name`     | string or `null`    | Optional label over the arrow, like a marking's name.                                                                                                                               |
| `locked`   | boolean             | Locked: the route, endpoints, sides and style do not change. Selecting, renaming and annotating remain free. The lock is **the arrow's only**: it does not come from the endpoints. |

The fields `fromSide`, `toSide`, `points`, `style`, `name` and `locked` may be missing in a hand-written file: they come in with
`null`, `[]`, `curve`, `null` and `false`, and the next write brings them.

An arrow with `points` empty whose default stroke crosses a screen is drawn around it (stage #5409); that route is never stored. Dragging one of its bends (a `point` handle in `straight` and `curve`, a `segment` handle in `elbow`) stores the drawn bends plus the change in `points` (and the sides the route was drawn with, when the arrow leaves them automatic), in one undo entry, so the arrow keeps the route the person saw after a reload; from then on it is a route of the person's and draws as such (a `curve` through its points, with no rounded corners). Removing every point, or the double click on an `elbow`'s segment, empties `points` and the route around comes back.

**The space of the `points` is not written: it derives from the two endpoints.**

- The two markings in the **same container** (equal and non-null `containerId`): the `points` are in **container pixels**.
  The route follows the container moved or resized on the canvas without recomputation, and survives swapping the image for one of
  the same resolution (if the resolution changes, the points are rescaled along with the markings).
- In **any other case** (different containers, one endpoint on the canvas or floating): the `points` are in
  **canvas units**.
- If an endpoint **changes space** (the marking is dropped outside the container, enters another, becomes floating, or the
  applied proposal moves it), the `points` are **deleted** and the arrow goes back to the default route. Moving an endpoint within
  its space leaves the route still: only the first and last stretches stretch.
- A perspective can keep **its own** `points` for the arrow (v28, `perspectives[].arrows`): the same space rule, with the canvas units being the ones of that perspective's view (where it puts the roots). See "Fields of v28 (arrow layout per perspective)".

**Anchors.** Each endpoint attaches to the **midpoint** of a side of the marking (`fromSide`/`toSide`); with the side `null`, the
side is the box's side facing the next point (the first waypoint, or the other endpoint's center; at the arrival,
the last waypoint or the source's center), chosen by the dominant axis of the vector from the center to the target (tie:
horizontal). The drawn route is departure anchor, waypoints and arrival anchor, in canvas units.

**The `points` in the elbow (`elbow`).** The elbow stroke only has horizontal and vertical stretches, leaves perpendicular to the
source's side and arrives perpendicular to the destination's side. There **each point of `points`
pins a middle segment** of the stroke, in stroke order, and only the coordinate perpendicular to the segment counts (the `x` of
a vertical segment, the `y` of a horizontal one; the other is ignored, and the app writes the segment's midpoint in it). Moving a
marking stretches only the first and last segments; the middle ones stay still. The `points` only apply if the count
matches the sides: odd when the first and last segments are parallel (both horizontal or both
vertical), even when they are perpendicular; otherwise, and with empty `points`, the default route applies (the shortest, with
a minimum departure and arrival stretch), which follows the markings. The elbow's automatic side looks at the center of the other
marking, never at the points. Dragging a middle segment moves it in parallel (one history entry) and double-clicking
it goes back to the default route.

**`[]` is the automatic route, and it goes around the other screens.** An arrow with empty `points` (as the drawn view has them: in a
perspective with its own layout for the arrow, that layout's `points`) whose ends are not in one container is drawn around the other
containers of its page when its default stroke (the sampled curve for `curve`, the polyline otherwise) would cross one: the obstacles are
the canvas rectangles of the page's containers except the ones that hold either end (canvas markings are not obstacles), the route keeps
a clearance of 16 canvas units, leaves and arrives perpendicular to the sides and uses the fewest bends it can; an automatic side may
be any of the four, a side the person chose (`fromSide`/`toSide` not `null`) is kept. `elbow` draws the orthogonal route, `straight`
draws it pulled taut and `curve` rounds its corners. An arrow whose default stroke crosses no screen, an arrow with both ends in one
container and an arrow with `points` are drawn exactly as before. The route is derived when the arrow is drawn and never stored: the
schema does not change, `points` stay the person's only, and an end enclosed by screens on every side gets the default route.

**Outside the containment tree.** The arrow has no `rect`, container or parent, is not a parent or a child, no drag
carries it and `get_marking_image` does not crop it. The settle only touches it to delete the `points` of an endpoint
that changed space.

**Cascade.** Deleting a marking deletes the arrows attached to it (as source or destination) and those arrows' annotations;
deleting a container deletes the arrows of its markings. The confirmation counts the arrows, and their annotations go into the
annotation count. An arrow's lock does not prevent deleting the marking it is attached to.

**Annotations on the arrow.** `annotations[].markingId` may be an arrow's id; the link between annotations
(`parentAnnotationId`) remains within the same owner. The type's `appliesTo` in the specialization (`marking`, `arrow` or
both) says where each type applies; see [`SPEC-FORMAT.md`](SPEC-FORMAT.md).

**New invariants:** `arrow-endpoint-missing` (the source or destination is not an existing marking), `arrow-self`
(source equal to destination) and the `duplicate-id` between arrow and marking or between two arrows. An annotation of an id that is neither
a marking nor an arrow remains `missing-marking`. **Repair:** an arrow with a nonexistent endpoint or linked to itself is
removed, and its annotations go in the next round; the repeated id has no mechanical repair (the file is rejected).

**Migration v12 → v13.** The migration writes `arrows: []` and **never creates an arrow**. A v13 `mapping.json` written before
arrows (without `arrows`) opens without migration, with `[]`.

## Fields of v14 (link roles and external documents)

v14 adds two fields, tied to the features of specializations' `formatVersion` 11
([`SPEC-FORMAT.md`](SPEC-FORMAT.md): `childRoles` and `docRepos`).

### Link role (`annotations[].parentRole`)

`parentRole` sits next to `parentAnnotationId` and is **always present**: `null` or the `id` of a role
(`childRoles[].id`) of the owner's type. A role accepts several children, with no maximum.

- **Opening invariant:** a non-null `parentRole` is a non-empty string (`empty-role`) and the annotation has an owner
  (`role-without-owner`). A file that violates either one is rejected, with the message; there is no mechanical
  repair.
- **Pending items** (computed, never written; they count in the "Incomplete" badge and in the Incomplete window, and do not
  block anything): `missing-role` (the owner's type declares `childRoles` and the child has no role) and
  `unknown-role` (the child has a role that the owner does not offer, including when the owner's type does not declare
  `childRoles`). A free owner or one of an unknown type generates no role pending item.
- **Who changes the role** (each gesture is an undo entry): creating the annotation already linked and with a role;
  changing the role; changing the owner (an owner that does **not** offer the current role clears the role **in the same
  entry**; one that offers it keeps it); removing the owner (clears the role). Otherwise the role is not touched: a role
  that stopped existing because the specialization was updated becomes a pending item.

### Local clone of the documents (`docRepos`)

```json
"docRepos": { "design-docs": { "localPath": "../design-docs" } }
```

Modeled on `platformRepos`: the key is the `id` from the specialization's `docRepos` (the same id in different
specializations is the same entry) and the value has only `localPath`, relative to the project folder, a non-empty
string. The MCP server is the reader; the app uses the folder connected in the browser. The object starts as `{}`.

### Migration v13 → v14

Every annotation gets `parentRole: null` and the project gets `docRepos: {}`. Existing links stay
**without a role**: if an owner's type later gains `childRoles`, the children show `missing-role`. As in
every migration, the original goes to `backups/` before the first write and the migration banner appears at the
top. An existing value is preserved.

## Fields of v15 (link in the same layer)

v15 neither adds nor changes fields: it only **widens the owner rule** (`parentAnnotationId`), tied to specializations'
`formatVersion` 13 ([`SPEC-FORMAT.md`](SPEC-FORMAT.md): `allowedChildren` with types from the
owner's own layer). A v14 file only needs the number bumped, and a v15 file opens in an earlier app
read-only.

- **The owner is in the same marking**, always. In which layer it may be depends on who the annotation is:
  - the **free** annotation still only has an owner in **another layer**;
  - the **typed** annotation may have an owner in the **same layer** (including of the same type) when the owner's type
    accepts its type in `allowedChildren` (the specialization decides; the `{ layer }` clause of the layer itself and the
    type's own id are valid from `formatVersion` 13). An owner in another layer remains as before;
  - **no cycle**: the chain of owners never returns to an already visited annotation (an annotation is never its own
    owner nor an ancestor's).
- The role (`parentRole`) works the same: the `id` of a `childRoles` of the owner's type, also when the owner and the
  child are in the same layer (the event that owns other events in the Success and Failure roles).
- **Opening invariant:** the owner exists, is in the same marking, forms no cycle, and the **free** annotation has
  no owner in its own layer (`annotation-parent-same-layer`). In the **typed** one, an owner in the same layer whose type
  does not accept the link does **not** prevent opening: it becomes the pending item `owner-not-allowed`.

### Migration v14 → v15

Only `schemaVersion` changes to 15; no data is altered. As in every migration, the original goes to
`backups/` before the first write and the migration banner appears at the top.

## Fields of v16 (perspectives)

A **perspective** is a slice of the project: which roots appear and where they sit on the canvas (until v28 it also hid
layers; see "Fields of v29"). The content is the project's; **only the position of the roots** changes from one perspective to another. The
**Full** one is implicit (it shows everything, in the usual position) and is not in the file. `mapping.json` only stores the
**"For everyone"** perspectives; the "Only me" ones stay in the browser of whoever created them, in the same format.

```json
"project": { "id": "6f1c…", "name": "…", "createdAt": "…", "updatedAt": "…" },
"perspectives": [
  {
    "id": "P1",
    "name": "Analytics",
    "items": [{ "root": "C2", "x": 1200, "y": 40 }]
  }
],
"arrivals": [{ "root": "M21", "from": "P1", "fromName": "Analytics" }]
```

- **`project.id`**: a UUID (non-empty string) created on migration and on project creation, which never changes. It
  keys what stays in the browser (the open perspective, the "Only me" ones). A file without it is rejected
  (`invalid-schema`); the v15 → v16 migration creates it.
- **Root**: the **container without a parent** (`parentId` null), the **canvas marking without a parent** (`containerId` and `parentId`
  null) and the **floating marking**. They are the only items that a perspective positions; what is inside a
  root follows the root.
- **`perspectives[]`**: `id` (unique among perspectives); `name` (unique among perspectives, case-insensitive
  and ignoring leading and trailing spaces); `items` (one entry per root, without repeats). Up to v28 there was also
  `hiddenLayers`; the v28 → v29 migration drops it.
- **`items[].x` and `items[].y`**: finite numbers, the **top-left corner of the root** in canvas units.
  It is the same as the container's `placement.x`/`placement.y` and the canvas or floating marking's `rect.x`/`rect.y`
  in Main. A root that is not in `items` does not appear in the perspective.
- **`arrivals[]`**: a "Came from…" mark of a root **created outside the Full one** that has arrived there. `root` is the root;
  `from` is the id of the source perspective (it may no longer exist); `fromName` is its name, stored so the mark
  survives the perspective.

### Validity rules (v16)

Each code below rejects opening (and has a mechanical repair, see "Inconsistent files"):

| Code                          | When                                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| `perspective-root-missing`    | `items[].root` is neither a container nor an existing marking.                                       |
| `perspective-root-not-root`   | `items[].root` exists, but is not a root (it has a parent, or is a container marking).               |
| `perspective-root-duplicate`  | The same root appears twice in the same perspective.                                                 |
| `perspective-duplicate-name`  | Two perspectives with the same name (case-insensitive, with `trim`).                                 |
| `duplicate-id`                | Two perspectives with the same `id`.                                                                 |
| `arrival-root-missing`        | `arrivals[].root` does not exist.                                                                    |
| `arrival-root-not-root`       | `arrivals[].root` exists, but is not a root.                                                         |
| `arrival-duplicate`           | The same root has two arrivals.                                                                      |
| `perspective-arrow-missing`   | `perspectives[].arrows[].arrow` is not an arrow of the project (v28).                                |
| `perspective-arrow-duplicate` | The same arrow has two entries in the same perspective (v28).                                        |
| `layer-icon-on-spec`          | A specialization layer (`spec` not `null`) stores an `icon` (v33): it comes from the specialization. |

`x` and `y` must be finite numbers and `name` and `fromName` strings (the schema); an empty or repeated name of a
perspective created in the app is refused by the model before reaching the file. Missing `perspectives` and `arrivals`
are worth `[]`.

### How a reader uses perspectives

- **Group by `parentId` as always**: containment is the project's, the same in every perspective. A perspective's position
  is **interface-only**: it does not change `parentId`, `rect`, `placement` or any annotation, and
  no perspective changes what the markings mean.
- **An arrow's layout** (v28): when a perspective has an entry for an arrow (`perspectives[].arrows`), the entry **replaces** the arrow's anchor sides, route (`points`) and `style` in that perspective; an arrow without an entry is drawn from `arrows[]` as always, and Main never reads the entries. The relation (`from`, `to`, annotations) is the arrow's and never changes. See "Fields of v28 (arrow layout per perspective)".
- A reader that does not draw the canvas may **ignore** `perspectives` and `arrivals`. Whoever writes the file by hand does not
  need to declare them.
- Key order: `project.id` first inside `project`; `perspectives` and `arrivals` right after `arrows`
  (before `annotations`); in each item, the keys in the order above (`id`, `name`, `items`;
  `root`, `x`, `y`; `root`, `from`, `fromName`).

### Migration v15 → v16

The project gains `project.id` (a new UUID; an existing `id` is preserved), `perspectives: []` and
`arrivals: []` (existing values are preserved). The migration never creates a perspective: Main keeps
showing everything, as before. As in every migration, the original goes to `backups/` before the first write and the
migration banner appears at the top. A v16 file opens in an earlier app read-only.

## Fields of v17 (reference to the whole annotation)

v17 neither adds nor changes file fields: it only admits a **new value** in `ref` fields and cells,
the fourth format `{ "annotationId" }` (see "References (`ref`)"), tied to specializations'
`formatVersion` 14 ([`SPEC-FORMAT.md`](SPEC-FORMAT.md): `accepts.annotations`). A v16 file only needs the
number bumped. An earlier app rejects the v17 file as a "newer version", instead of showing broken `ref`s.

- **Value:** `{ "annotationId" }`, without `key`, `entryId` or `rowId`.
- **Target:** a typed annotation of a type covered by `accepts.annotations`, of the same specialization as the
  source, in any marking or container, never the source annotation itself.
- **Pending items:** target deleted → `broken-ref`; type that is no longer accepted → `ref-not-accepted`.

### Migration v16 → v17

Only `schemaVersion` changes to 17; no data is altered. As in every migration, the original goes to
`backups/` before the first write and the migration banner appears at the top.

## Fields of v18 (drawing mode)

v18 adds the **drawing mode**, which chooses the mode of the specializations' `tokens` (`light`, `dark`…;
see [`SPEC-FORMAT.md`](SPEC-FORMAT.md), `formatVersion` 15) with which the components are drawn. It does not
depend on the interface's light/dark theme.

- **`drawingMode` at the root** (string until v23, a map since v24: see "Fields of v24"; optional): the project's mode. Absent, each specialization uses its
  **first mode**.
- **`containers[].drawingMode`** (string until v23, a map since v24; optional): the mode that the container pins. Absent, the container **follows the
  project**. The canvas marking (`containerId` null) always follows the project. A marking's effective mode is
  its container's, if it pins one; otherwise the project's.
- **`null` in the container** is read as absent and **is not written**; the field only appears in the file when it has a value.
- **Name:** the same pattern as the specialization's modes (`^[a-z0-9][a-z0-9-]*$`).
- **Undeclared mode:** a mode that no specialization of the project declares in `tokens.modes` is still
  written, and the drawing falls back to that specialization's first mode; the problem report counts it (`drawing-mode`). The file is not
  rejected.

- **Minimum marking size:** a marking with an annotation of a type **with a component** is valid from **1 px** per side
  (the component's `minSize`, if any, still governs gestures and the MCP); a regular marking keeps **8 px** in
  gestures and the MCP. **Reading the file** accepts any marking of 1 px or more, with or without a component: the
  `rect-too-small` invariant only applies below 1 px. No new field and no migration.

An earlier app rejects the v18 file as a "newer version", instead of ignoring the mode and drawing wrong.

Since v24 the stored `drawingMode` is a map axis → entry, not a string (see "Fields of v24 (drawing mode axes and background token)"); what this section says about absent, pinned and followed modes holds for each axis.

### Migration v17 → v18

Only `schemaVersion` changes to 18; no data is altered (no mode is created). As in every migration, the original
goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v19 (density)

v19 adds the **container density**: how many image pixels one **component unit** is worth (1 dp on
Android, 1 pt on iOS, 1 CSS px at 1x). The component's numbers (`size`, `minSize`, sizes, `gap`, `padding`,
`font.size`…; see [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md), "Units and density") are units; the
markings, arrows and containers remain in image pixels and canvas units. In a 3x capture (1080 px
for 360 dp) the density is 3.

- **`containers[].density`** (number, optional): from **0.5 to 8**; absent or `null` is worth **1**. It comes after
  `background` and `drawingMode`. The file only stores the field when it has a value and **`null` is not written**.
- **Invariant `container-density`:** a present `density` must be finite and from 0.5 to 8; outside that, reading
  reports the violation (the MCP refuses the value with the same code).
- **What density changes:** the component's drawing (the scene root carries `translate · scale(density)`), the
  marking's `minSize` (`minSize` × density, rounded up), the instance's initial size (`size` × density), Arrange and the
  fit to content (they measure in units and write in pixels) and the drawing proof. No marking pixel
  changes when the density changes; the specialization and the component do not change.
  Replacing the container's image with another resolution does change it: the density is multiplied by the ratio
  of the widths (`snapScale(density × new width ÷ old width)`, clamped to 0.5–8; 1 is not written), so a
  component keeps its size in units.
- **Proposal:** the container's `density` field goes in the proposal's `formatVersion` 7 (see
  [`PROPOSAL-FORMAT.md`](PROPOSAL-FORMAT.md)).

An earlier app rejects the v19 file as a "newer version", instead of discarding the density when writing.

### Migration v18 → v19

Only `schemaVersion` changes to 19; no data is altered (no density is created). As in every migration, the
original goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v20 (direction and anchor)

v20 adds the **reading direction**: `ltr` (left to right) or `rtl` (right to left). The components' engine receives it and mirrors
rows (`row`), grids, the `start` and `end` positions and
`mirror` nodes (see [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md), "Reading direction"). The **anchor**
links a marking to another one in the same space (tooltip, badge, menu) and comes in the same version (v20); it comes after the direction, below.

- **`direction` at the root** (`"ltr"` or `"rtl"`, optional): the project's direction. Absent is worth `ltr`. It comes after
  `drawingMode`.
- **`containers[].direction`** (`"ltr"` or `"rtl"`, optional): the direction that the container pins. Absent, the container
  **follows the project**. The canvas marking (`containerId` null) and the floating one always follow the project. A marking's effective
  direction is its container's, if it pins one; otherwise the project's; otherwise `ltr`. It comes after
  `drawingMode` and before `density`.
- **`null` in the container** is read as absent and **is not written**; the field only appears in the file when it has a value.
  Any value other than `ltr`/`rtl` is a schema error (the file does not open).
- **What direction changes:** only the drawing and Arrange of components (rows and grids mirror, the first child
  of a row sits at the right, the position of a new child comes to the left of the last one). No marking pixel
  changes when the direction changes; the specialization and the component do not change.
- **Proposal:** the `direction` field of the container and of the `project` entity goes in the proposal's `formatVersion` 8 (see
  [`PROPOSAL-FORMAT.md`](PROPOSAL-FORMAT.md)).

### Anchor (`markings[].anchor`)

- **`anchor`** (object, optional): the marking declares **another marking in the same space** as its anchor. The keys:
  `to` (required: the id of the anchor marking); `side` (`top`, `bottom`, `start` or `end`: on which side of the anchor the
  marking sits, outside it); `align` (`start`, `center` or `end`: the alignment along that side; `corner-start` or `corner-end` since v22: the marking's **center** on the anchor's corner, see "Fields of v22"); `offset`
  (`{ main, cross }`, numbers). `main` is the distance from the anchor's edge (negative overlaps); `cross` is the
  offset **along** the side and is **logical**: with `side` `top` or `bottom`, positive goes in the reading
  direction (to the right in `ltr`, to the left in `rtl`); with `start` or `end`, positive goes down. Both
  are in **container pixels** (like the `rect`; on the canvas, in its units). `start` and `end` follow the effective
  direction (see above).
- **Absent keys** (`side`, `align`, `offset`) take the defaults of the marking's component (the `anchor` key
  of the component's root, in units converted by the container's density; see [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md),
  "Anchor") and, without those, `top`, `center` and `{ main: 0, cross: 0 }`.
- **`null` and absent** are the same ("no anchor"). The key is only **written** when present and non-null: a project
  without anchors comes out the same as before.
- **Invariants** (in the same set as the other validity rules): `anchor-missing` (`to` is not an existing
  marking), `anchor-self` (the marking anchored to itself), `anchor-other-space` (the anchor is in another
  container, or one is on the canvas and the other in a container) and `anchor-cycle` (A anchored to B and B to A, directly or
  through a chain). The mechanical repair is to drop the anchor (`anchor: null`; the marking stays where it is, and in a cycle
  each of those that close it is dropped), the same as the model does when deleting the target. Only markings
  count (never a container or an arrow).
- **It is not containment.** The anchor is a relation beside the containment tree, like the arrow: `parentId`
  remains decided only by geometry (`settleHierarchy` does not read it), and the `rect` remains the truth. The
  marking **does not follow the anchor on its own**: it only snaps back through an **action** (**Snap to anchor** in the app,
  `snap_to_anchor` and `create_marking` without `rect` in the MCP).
- **Moving carries along; resizing does not.** Moving the anchor (dragging, the keyboard arrows, `update_marking` with `move` in the MCP, a
  multi-selection) moves the markings anchored to it, **even locked ones**, and their descendants, and those anchored
  to them, in a chain: the same offset, in one undo entry. Resizing the anchor moves none.
- **Deleting the anchor** sets `anchor: null` on the anchored markings (they stay where they are).
- **Leaving the target's space drops the anchor.** When the anchored marking leaves the target's space (moved out of the
  container, to another container or to the canvas), the model writes `anchor: null` on it instead of refusing the operation
  (`anchor-other-space` only applies when **writing** an anchor between different spaces); the same holds when it is the target that
  leaves the anchored markings' space. The `rect` does not change because of this.
- **Index.** `projectIndex(p)` gains `anchoredBy` (target to the anchored markings, in array order) and `anchorOf` (marking
  to the target's id).
- **Proposal:** the anchor in marking creation and change raises the proposal to `formatVersion` 9 (see
  [`PROPOSAL-FORMAT.md`](PROPOSAL-FORMAT.md); `snap_to_anchor` alone does not raise it: it is just the Position); the review shows it as the "Anchor" field and the snap as the usual Position.

An earlier app rejects the v20 file as a "newer version", instead of discarding the direction or the anchor when writing.

### Migration v19 → v20

Only `schemaVersion` changes to 20; no data is altered (no direction or anchor is created). As in every migration, the
original goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v21 (pages)

v21 divides the canvas into **pages**: each page is a canvas of its own, with its own containers, canvas markings and arrows.
A project with one page looks exactly like a v20 one.

- **`pages`** (array, at the root, after `docRepos` and before `layers`): each entry is `{ "id", "name" }`. The list order is the order of
  the tabs. There is always at least one page. The name is trimmed, not empty, and unique ignoring case and accents
  (`page-duplicate-name`); ids are unique among pages, containers, markings and arrows (`duplicate-id`).
- **`containers[].pageId`** (string, after `parentId`): the page the container lives on. Required (`page-required` when empty, `page-missing` when it is not on the list).
- **`markings[].pageId`** (string or `null`, after `parentId`): the page of a **canvas marking** (`containerId` null). A marking inside a container
  has `pageId: null` (its page is its container's). A canvas marking without a page is `page-required`, and so is a marking inside a container that carries a `pageId` (repaired to `null`).
- **Everything is decided inside a page.** Containment (`settleHierarchy`) only compares things of the same page, so a canvas marking never
  wraps a container of another page and a marking never enters a container of another page. Images only overlap-check against
  the ones on their page. An arrow and an anchor between canvas markings of different pages are refused
  (`arrow-cross-page`, `anchor-other-space`). A parent on another page is `page-parent-mismatch`.
- **Moving roots between pages** (`moveRootsToPage`): a root takes everything that belongs to it along (`rootMembers`), shifted by a **whole**
  offset (`ceil` in `x`, `round` in `y`) to the right of the destination's content (right edge + the gap between images), at its top (an
  empty page: the origin). An arrow or an anchor between the group and what stays is refused (`page-arrow-crossing` or `page-anchor-crossing`, with the lists of arrows and anchors): the move never releases an anchor in silence. The perspectives that
  had a moved root place it to the right of what they already show on the destination page.
- **Deleting a page** (`deletePage`): the content goes to another page (every root, as above, locked ones included, which stay locked) or is discarded. The last page cannot be deleted (`page-last`).
  One undo entry.
- **Perspectives and pages:** a perspective keeps the same roots; the app shows the part that is on the current page. `pageView(project, pageId)`
  is the project cut by a page.

### How a reader uses the pages

A reader that does not care about pages (an agent, a script) can keep reading `containers` and `markings` as before: the coordinates
are still pixels of the container and, for a canvas marking, units of the canvas **of its page**. Two things from different pages can sit at
the same canvas coordinates without being near each other: compare positions only among items with the same page (`containers[].pageId`,
`markings[].pageId`, or the container's for a marking inside it).

An earlier app rejects the v21 file as a "newer version", instead of discarding the pages when writing.

### Migration v20 → v21

`pages` is created with one page (new UUID; the app names it "Page 1" in English and by its language otherwise); every container gets its `pageId` and
every canvas marking gets `pageId` of that page; markings inside a container get `pageId: null`. A `pages`/`pageId` already in the file is kept. As in
every migration, the original goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v22 (corner alignment)

v22 adds two values to the anchor's `align` (`markings[].anchor.align`), **`corner-start`** and **`corner-end`**, so that a marking such as a Badge on a bare icon keeps its **center on the anchor's corner** while it grows (`3`, `12`, `99+`). Nothing else in the file changes.

- **Where the center goes** (`side` is the anchor's side, `start` and `end` follow the effective direction; in `rtl` the start edge is the right one):
  - `top` or `bottom`: the center x is the anchor's start edge (`corner-start`) or end edge (`corner-end`); the center y is the anchor's top edge (`top`) or bottom edge (`bottom`).
  - `start` or `end`: the center x is that side's edge of the anchor; the center y is the anchor's top edge (`corner-start`) or bottom edge (`corner-end`).
  - So `top` + `corner-end` and `end` + `corner-start` name the same corner (the top end one).
- **`offset`** still adjusts from the corner: `main` moves the marking outward (positive away from the anchor) and `cross` moves it along the side (in the reading direction on `top`/`bottom`, downward on `start`/`end`). The rectangle is rounded to integers like the other alignments, and, like them, **Snap to anchor** clamps it inside the container's image with a warning: a badge on an icon within half its size of the image edge ends up shifted, with its center inside the corner.
- **Kept while growing:** the center is computed from the marking's current size, so **Snap to anchor** (and **Arrange**, which fits the marking and then snaps) keeps the center on the corner at any width. Resizing the marking by hand does not move it until the next snap, like with the other alignments.
- **The component root** accepts the same two values in `anchor.align` (component `formatVersion` 4; see [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md), "Anchor"): the type's default applies when the marking does not say.
- **The proposal does not change version:** it stays at `formatVersion` 9 when it uses the anchor (see [`PROPOSAL-FORMAT.md`](PROPOSAL-FORMAT.md)); an older reader that meets a corner value gives a read error on the project, never a partial application.

An earlier app rejects the v22 file as a "newer version" (read-only), instead of failing to read or discarding a corner value when writing.

### Migration v21 → v22

Only `schemaVersion` changes to 22; no data is altered (no corner value is created). As in every migration, the original goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v23 (container classes)

v23 adds the container's **classes**, the choice that a specialization's **chosen** sets need (`containerClasses` without `by`, specialization `formatVersion` 21; see [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Container classes (`formatVersion` 21)"): which platform or form factor the container shows. The sets **computed** from the size (`by: "width"` or `"height"`) are not stored: they follow the container's size in units (size ÷ `density`) every time they are read.

- **`containers[].classes`** (object, optional): `set id → class id`, e.g. `{ "platform": "android", "formFactor": "tablet" }`. Absent, `null` and `{}` mean no choice, and a read project never holds an empty map; the writer leaves the key out. It is written after `density`. The same key goes on a container of a proposal (see [`PROPOSAL-FORMAT.md`](PROPOSAL-FORMAT.md), `formatVersion` 11).
- **Shape of the ids:** every set id and every class id must match `[a-z0-9-]+`; outside that, reading the file fails with a schema error, and the model's `setContainerClass` and the MCP refuse the write with the error code `container-class`. The model does **not** check the choice against the specializations: a set or a class that no applied specialization declares is **kept** (the specialization may be removed or updated later, and the choice comes back when it is declared again); `undeclaredContainerClasses` lists them, but no screen shows them yet. A choice stored in a **computed** set also counts as undeclared and is ignored. The MCP is stricter when writing (`invalid-arguments` with the chosen sets and their classes).
- **Effective classes of a container:** the stored choice of the chosen sets plus the class each computed set gives for the container's size in units. The union of the sets is by set id (the first declaration gives the name and the kind; chosen sets merge their classes by id, in order of appearance; a computed set keeps the thresholds of its first declaration).
- **A choice is declared when some specialization declares the set as chosen:** a stored choice in a set id that at least one applied specialization declares as chosen (with a class one of those declarations lists) is declared, even if an earlier specialization declares the same id as computed; the problem report lists the others as undeclared (`container-class`). The effective classes above stay the union (the first declaration wins), but a component reads the classes of its own specialization.
- **Nothing else changes:** the marking, the layer and the annotation do not carry classes, and the specialization keeps its own format.

An earlier app rejects the v23 file as a "newer version" (read-only), instead of discarding the classes when writing.

### Migration v22 → v23

Only `schemaVersion` changes to 23; no data is altered (no class is created). As in every migration, the original goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v24 (drawing mode axes and background token)

v24 turns the **drawing mode** into a map **axis → entry**, because a specialization can declare several mode axes (`tokens.axes`, specialization `formatVersion` 23; see [`SPEC-FORMAT.md`](SPEC-FORMAT.md)): `theme` and `contrast`, say, each with its own entries. The mode of v18 (`light`, `dark`…) is the entry of the `mode` axis, the one a library with `modes` declares.

- **`drawingMode` at the root** (object, optional): the project's choice, e.g. `{ "theme": "dark", "contrast": "high" }`. An axis that is not listed uses the **default** entry of the axis (the first one declared). An empty map and `null` mean no choice, a read project never holds an empty map, and the writer leaves the key out.
- **`containers[].drawingMode`** (object, optional): the axes the container **pins**. It follows the project in the axes it does not list. `null` is read as absent, an empty map is not written. The canvas marking (`containerId` null) always follows the project.
- **Effective entry per axis** (of each axis the applied specializations declare): the container's entry, else the project's, else the default entry of the axis. A marking in a container takes the container's; a canvas marking, the project's.
- **Shape of the names:** every axis and every entry must match `[a-z0-9][a-z0-9-]*`; outside that, reading the file fails with a schema error, and the model and the MCP refuse the write with `invalid-name`.
- **The model does not check the choice against the specializations:** an axis, or an entry of a declared axis, that no applied specialization declares is **kept** (the specialization may be removed or updated later, and the choice comes back when it is declared again) and drawn with the default entry; `undeclaredDrawingMode` lists them and the problem report counts them. The MCP is stricter when writing (`invalid-arguments` with the declared axes in `details`).
- **Key order:** unchanged; the map's keys are written in the order the model holds them.
- **Background token (`containers[].background`):** the `background` of a container **without a file** is either `"#RRGGBB"` (uppercase) or `{ "$token": "<name>" }`, the name of a **color** token of an applied specialization (`[a-z0-9][a-z0-9-]*`; the object is strict, any other key is a schema error). For example, `"background": "#FAFAFA"` stays valid as it is, and `"background": { "$token": "surface" }` follows the library. The token counts as a background in `container-content` (`file` is `null` if, and only if, `background` is not `null`); a container with a file still has `background: null`.
- **How the token resolves:** in the container's **effective drawing mode** (the entry per axis above), the name is read in the **first applied specialization** (the order of the project's `specializations`) whose `tokens` declares it with a **color** value (a number of the same name in an earlier specialization is skipped). A color with alpha is composited over white, and `transparent`/`none` become white, so the board stays opaque, like a `#RRGGBB`. A token that no applied specialization declares as a color (the library was removed or updated) **stays stored**, draws `#FFFFFF` and the problem report (**Settings** › **About** › **Copy**) lists the container (`background-token`). Changing the project's or the container's drawing mode changes the color the same way it changes the components.
- **Who writes it:** only an agent, through `add_container`/`update_container` (the MCP refuses a token no applied specialization declares as a color). The app never writes a token background: Details shows the token name and the resolved color, read-only, with a **Use a fixed color** button that replaces it with the resolved `#RRGGBB` (one undo entry).
- **Proposal:** the map goes in the proposal's `formatVersion` 12 (see [`PROPOSAL-FORMAT.md`](PROPOSAL-FORMAT.md)); a proposal of 6 to 11 with a string is read as `{ "mode": s }`.

An earlier app rejects the v24 file as a "newer version" (read-only), instead of reading the map as a string and drawing wrong.

### Migration v23 → v24

A string `s` in the project's or a container's `drawingMode` becomes `{ "mode": s }`; nothing else changes (no mode is created, an absent one stays absent). The background token adds **no migration**: every `#RRGGBB` background stays valid and unchanged; a v24 file only holds a `{ "$token": … }` background when an agent wrote one. As in every migration, the original goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v25 (decorative marking)

v25 adds the **decorative** marking: a marking that dresses a screen (a frame, a bracket, a line) and must not take other markings in as children.

- **`markings[].decorative`** (boolean, optional): absent reads as `false`. The writer writes it **only when `true`**, right after `floating`.
- **Space and parent.** A decorative marking takes its space by geometry like any non-floating marking, and has a parent like any marking: the **smallest non-decorative** marking of its space that contains it (same ties as before).
- **Never a parent.** A decorative marking is not a candidate parent for a marking, for a container (a container's parent is a canvas marking that is neither floating nor decorative), for the free-placement parent or an obstacle, or for what a wrap encloses. With equal rectangles a non-decorative marking may be the decorative one's parent; two decorative markings with equal rectangles are never each other's parent. The parents of the non-decorative markings and containers are the same as in the same project without the decorative markings.
- **Not floating.** A marking is never both `decorative` and `floating` (`decorative-floating`); the model refuses to set the second flag on a marking that has the first, with the same code.
- **New invariants:** `parent-decorative` (a marking's parent is decorative; the repair sets `parentId` to `null` and the next geometry operation settles it) and `decorative-floating` (the repair turns `decorative` off and reports `decorative-cleared`). A container whose parent is decorative falls under `container-parent-not-canvas`.
- **Order.** A marking **created** decorative is put first among its siblings, so it is drawn below them; turning the flag on later does not reorder.
- **Why the version changes:** an earlier app would silently drop the unknown key when writing; with the new version it opens the file read-only instead.

### Migration v24 → v25

Only `schemaVersion` changes to 25; no data is altered and nothing is settled. As in every migration, the original goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v26 (variants of a screen)

v26 links containers that are the same screen in different sizes (for instance compact and expanded), so a reader can go from one to the other and compare what each maps.

- **`containers[].variantGroup`** (string, optional): a string (the app writes a `crypto.randomUUID()`); an empty one reads as absent and is not written, like `null`. **The containers with the same value are variants of each other**; there is no main one, and the link says nothing about the container class (v23) or the page (v21). Absent or `null` means no link; `null` is read as absent and **never written**. The writer puts the key last in the container, after `classes`. The same key goes on a container of a proposal (see [`PROPOSAL-FORMAT.md`](PROPOSAL-FORMAT.md), `formatVersion` 14).
- **A group of one** (a `variantGroup` that no other container shares) is **not an error**: it is read and kept, gives no variant and no check, and means no link. A proposal accepted in part, or a file written by hand, can leave one. Every operation of the model that leaves one (linking merges groups, unlinking, deleting a container, deleting a page with its content) drops the key of the member left alone, so the app never writes one by itself.
- **Pages.** The variants can be on any page. Moving a container to another page, or deleting a page with "Move the content to…", keeps the link; deleting a page with everything in it removes its containers and the rule above applies.
- **Lock.** A locked container can be linked and unlinked like it can be renamed.
- **A reader's check (informative).** The annotation types (`spec/type`) that a marking of another variant has and no marking of this container has, skipping a type whose `appliesIn` (v23) excludes the class this container has. It is only a hint: it is not a pending item and does not enter `issues`.
- **No new validity rule.** Every `variantGroup` that passes the schema is valid.
- **Why the version changes:** an earlier app would silently drop the unknown key when writing; with the new version it opens the file read-only instead.

### Migration v25 → v26

Only `schemaVersion` changes to 26; no data is altered. As in every migration, the original goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v27 (stored structure)

v27 stores the structure of a **materialized** marking: its parent and the slot of the parent that holds it. Until v26 the parent of every marking was derived from the geometry; a marking that draws a component (a card, a row, a screen bar) holds its children in slots, and a child sits in a slot because someone put it there, not because the rectangles overlap.

- **Nature.** A marking is **materialized** when one of its own annotations is typed with an annotation type that declares a `component` (see [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md)); every other marking is an **observation** marking. Only the applied specialization decides; no file is read. Floating and decorative are flags on top of the nature. Removing the annotation turns a marking back into an observation marking.
- **`markings[].slot`** (string, optional): the slot of the parent that holds the marking, written right after `parentId` and only when set. Absent means no slot (a component with a single slot never stores it). It is only valid on a materialized marking whose parent is a materialized marking (`slot-without-parent`).
- **An observation marking's parent** is still derived: the smallest **observation** marking of its space that contains it, never a materialized one. A bare marking drawn inside a card has, as parent, the observation marking around the card (or none), not the card.
- **A materialized marking's parent** is the stored `parentId` (an observation marking or a materialized one). The settle never recomputes it and never looks at the rectangle: a child may cross the edge of its parent or leave it (`rect-outside-parent` is not reported for it). The settle only drops an **invalid** stored parent to `null`, keeping the `rect` and removing the `slot`. A parent is invalid when it does not exist, is the marking itself, is in another container or page, is floating or decorative, or is part of a cycle (every marking in the cycle becomes loose).
- **Space.** A materialized child lives in its parent's space and travels with it when the parent changes space (the set keeps its units, see "Fields of v13 (containment)", rule 4).
- **A container's parent** is never a materialized canvas marking.
- **The creation rule.** A materialized marking that is created **without** an explicit parent takes, once, the parent the geometry gives at that moment: the smallest non-floating, non-decorative marking of its space that fully contains it, **of either nature**; a marking that **becomes** materialized (an annotation with a component type is added, or a type or a library update gives it a component) takes it the same way. After that the parent is stored and no geometry changes it. The slot is today's assignment, written when the component catalog is at hand (a child of a parent with several slots; a component with a single slot never stores it).
- **A nature change.** A marking that becomes an observation marking (its annotation is removed or converted to free, or a library update takes the component from its type) loses its `slot` and takes its parent from the geometry among observation markings. Its stored children stay its children: an observation parent is allowed.
- **Setting the parent** (`setMarkingParent`, only a materialized marking): a materialized parent must have a slot and `slot` is required when it has several (`slot-missing`); an observation parent takes none; `null` makes the marking loose and the `slot` goes away. An observation marking has no parent to choose (`parent-by-geometry`); a floating or decorative parent, the marking itself and a descendant are `invalid-parent`. A parent in another space takes the marking and its stored subtree into it, keeping their units. The position among the children of the slot is the array order.
- **Moving** a marking carries its stored children, and theirs, in every space, the canvas included; an observation marking's geometric children keep the rule of the space (carried in a container, redone on the canvas). Resizing moves no child. **Wrap** makes the new observation marking the stored parent of the selected materialized markings that are loose or have an observation parent, and fails with `invalid-parent` for a child of a materialized slot. A **duplicate** keeps the parent and the slot, right after the original among its siblings; a **paste** keeps them when it lands in the same space and the parent exists, otherwise the creation rule applies.
- **Why the version changes:** an earlier app would silently drop the unknown `slot` key when writing; with the new version it opens the file read-only instead.

### Migration v26 → v27

Only `schemaVersion` changes to 27; no data is altered and nothing is settled. As in every migration, the original goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v28 (arrow layout per perspective)

v28 lets a **perspective** keep its own **layout** of an arrow: the anchor sides, the route and the style. Until v27 the layout was only the arrow's (`arrows[]`) and every perspective drew it the same way, with the route derived from it. An arrow drawn between two roots that sit far apart in one perspective and side by side in another needed two layouts and had only one.

```json
"perspectives": [
  {
    "id": "P1",
    "name": "Analytics",
    "items": [{ "root": "C2", "x": 1200, "y": 40 }],
    "arrows": [
      { "arrow": "5d1c…", "fromSide": "right", "toSide": null, "points": [{ "x": 1180, "y": 90 }], "style": "elbow" }
    ]
  }
]
```

- **`perspectives[].arrows`** (optional list): at most **one entry per arrow**, written right after `items` and **only when the list is not empty** (an operation that empties it removes the key). Absent, or an empty list read from a hand-written file, means that the perspective has no layout of its own.
- **An entry is whole**: `arrow` (the id of an arrow of the project), `fromSide` and `toSide` (`top`, `right`, `bottom`, `left` or `null` for the automatic side), `points` (finite `{ x, y }`) and `style` (`straight`, `curve` or `elbow`). All five keys are required: the entry **replaces** the arrow's whole layout in that perspective, never part of it.
- **Who reads it.** The view of a perspective draws an arrow that has an entry with the entry's sides, style and points as they are; an arrow without an entry is drawn from `arrows[]` as before (the route derived from Full). Main (the implicit Full one) **never** reads the entries. The relation (`from`, `to`, `name`, `locked`, annotations) is always the arrow's.
- **The first edit copies what the perspective shows.** The first edit of an arrow's layout in a perspective creates the entry from the arrow **as that perspective draws it** (Full's sides and style; the points kept when both ends are in the same container, shifted when both are in the same root, `[]` between roots) and then applies the edit. From then on a change of the arrow's sides, route or style in Full does not reach that perspective, until its entry is removed ("Use Full's layout").
- **The space of `points`** follows the rule of "Fields of v13 (arrows)": container pixels when both ends are in the same container, otherwise canvas units **of the perspective's view**. They do not move when a root moves in the perspective: only the first and last stretches follow the ends.
- **The lock freezes it everywhere.** An arrow's `locked` also blocks its layout in every perspective.
- **Life of an entry.** It stays while the arrow exists, even when the arrow is not shown in that perspective (an end's root is not in it): it comes back as it was when the root returns. Deleting the arrow, directly or with the marking, container or page that takes it along, removes its entries from every perspective; deleting a perspective takes its entries. A perspective created from another one (duplicate, or "start from") copies its entries; Full and Empty start with none.
- **An end changes space: the points go.** When an end of the arrow changes space (it settles into or out of a container, becomes floating, is swapped to a marking in another space, or an applied proposal moves it), every entry of that arrow gets `points: []` and keeps its sides and style, the same rule as the arrow's own `points`. Replacing a container's image rescales the container-pixel points of the entries, and moving roots to another page shifts the canvas-unit points of the entries by the offset that perspective gives its roots.
- **Proposals never carry it.** A proposal has no field for an arrow's layout per perspective; applying one keeps the entries (except what the rules above do).
- **Invariants and repair.** `perspective-arrow-missing` (an entry whose `arrow` is not an arrow of the project) and `perspective-arrow-duplicate` (a second entry of the same arrow in the same perspective); the issue is the perspective, with the arrow id in `otherId`. The repair drops the missing entries and keeps the first of the repeated ones.
- **"Only me" perspectives** (the ones that stay in the browser) use the same format; one stored without `arrows` still loads.
- **Why the version changes:** an earlier app would silently drop the unknown `arrows` key of a perspective when writing; with the new version it opens the file read-only instead.

### Migration v27 → v28

Only `schemaVersion` changes to 28; no data is altered (no `arrows` key appears in any perspective) and nothing is settled. As in every migration, the original goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v29 (perspectives without layers)

v29 takes layers out of the perspective: a perspective is only a **cut of containers** (which roots appear and where they sit). The same layers show in every perspective, so there is no per-perspective visibility to store.

- **`perspectives[].hiddenLayers` leaves the format.** A reader that finds it in a v29 file ignores it, and the app never writes it. The `perspective-layer-missing` validity rule and its repair leave with it.
- **A free layer exists only while it has annotations** (`spec: null` and no annotation with its `layerId`). The migration removes the ones that have none; a specialization layer stays, empty or not. The app and the MCP keep the rule from then on (a free layer is born together with its first annotation and goes away with its last one).
- **Why the version changes:** an earlier app would read `hiddenLayers` as required (an old file without it is refused) and would keep empty free layers; with the new version it opens the file read-only instead.
- **"Only me" perspectives** (the ones that stay in the browser) use the same format; an entry stored with `hiddenLayers` still loads (the key is ignored) and is never written back with it.

### Migration v28 → v29

Each perspective loses `hiddenLayers`, and every layer with `spec: null` that no annotation cites by `layerId` is removed (the other layers keep their order). Nothing else changes: `comments/` is not read, so a comment anchored on a removed layer becomes an orphan (it stays listed and nothing is deleted). As in every migration, the original goes to `backups/` before the first write and the migration banner appears at the top.

## Fields of v30 (type styles and icon packs)

v30 adds two optional root lists and one optional annotation field. Each is absent when empty and never written empty; an older app opens a v30 project read-only.

- **`styles`**: `[{ id, name, type: { specId, typeId }, values }]`. A style is a named set of values for one annotation type. `values` has the same shape as a typed annotation's, holds only fields of the type and never a `ref` field; `table` rows carry `_id`.
- **`iconPacks`**: `[{ id, name, file }]`, with `file` exactly `icons/<id>.json`. The content is a `mapping-icons` file (formatVersion 1 to 4) that lives in memory (`ProjectIconPack.icons: IconSet | null`), not in `mapping.json`; a missing or invalid file loads as a pack with no icons and an `open.readIconPack` entry in the error log. The session writes `icons/<id>.json` before `mapping.json` and removes a file no longer cited after it; the zip carries the `icons/` folder.
- **`annotations[].style`**: a style id of the annotation's own type; absent when none.

**Resolution order, per field** (`resolvedValues` in `src/model/styleResolve.ts`, memoized by project version): the stored non-empty value of the annotation; else, with a style of the type, a linked field and a valid non-empty style value, the style's; else the stored empty value.

**Linked and copied.** `enum`, `number`, `color` and `icon` are linked: the annotation can keep the field empty and follow the style. `string`, `date` and `table` are copied into the annotation, unless the library field says `appearance` (`true` linked, `false` copied). A `ref` field never goes in a style.

**Operations** (`src/model/styles.ts`, one undo entry each):

- Creating an annotation with a style stores the linked fields the style sets empty and copies the copied fields (new row ids). `applyStyle` sets `style`, clears the linked fields the style sets and writes copied fields only where empty (an annotation that already had a style detaches from it first).
- An **override** is a linked field the style sets that the annotation stores non-empty. Editing a linked field to the style's own value stores it empty (the link stays). Reset clears one or all overrides.
- **Detach** writes the style's linked values into the cleared fields and drops `style`, so the look does not change. It is the only way to leave a style ("None" in the picker and `style: null` in an MCP batch detach).
- Editing a style changes its name or values for every user in one undo entry; a linked key the style gains is cleared on the users whose stored value is empty or equals the field's spec default. Deleting a style detaches every user first, in one undo entry.

### Migration v29 → v30

Adds nothing: the keys are absent. The file only gets the number bumped on save.

## Fields of v31 (authorship)

v31 adds two optional keys to each marking (`markings[]`) and to each arrow (`arrows[]`): **`created`** (who created it and when) and **`edited`** (who last changed its content and when). Nothing else carries them: an annotation records nothing of its own, and a change to one counts on the marking or arrow that owns it. A container, a layer, a page and a style have no authorship.

```json
{
  "id": "M1",
  "name": "Note",
  "created": {
    "by": { "name": "Ana Costa", "email": "ana@example.com" },
    "at": "2026-12-10T10:00:00.000Z"
  },
  "edited": {
    "by": { "name": "Bruno Lima", "email": "bruno@example.com" },
    "at": "2026-12-11T09:30:00.000Z"
  }
}
```

- **Shape.** Each is `{ "by": { "name", "email" }, "at": "<ISO 8601>" }`. `by` follows the rule of a comment's `resolved.by`: `name` and `email` are trimmed and not empty. `at` is read like every other date (a time zone becomes UTC). `by` is absent when nobody was identified (`{ "at": "…" }`); `at` is always there. An empty object, an empty name or email and a bad `at` make the file invalid, like any schema error. There is no other invariant and no repair.
- **Absent means unknown.** Every marking and arrow from before v31 has neither key, and so has one nobody created or changed through the app. `created` and `edited` are never written empty or `null`.
- **Order.** `created` then `edited` are the last keys of the marking and of the arrow, written only when present; `by` holds `name` then `email`, and the stamp holds `by` then `at`.
- **What counts as a creation.** A marking or arrow that was not there before the change. A paste or a duplicate is a new marking: the copy gets its own `created` (the person who pasted) and no `edited`, whatever the original carried.
- **What counts as an edit.** Content only: the marking's (or arrow's) `name`, and its annotations: one added, removed, moved to or from it, or changed in any stored key (`name`, `type`, `layerId`, `values`, `entries`, `style`, `parentAnnotationId`, `parentRole`). The creator's own edit writes `edited` too; a reader decides what to show.
- **What never counts.** Geometry (a move, a resize), the container or the page, the parent and the slot, the lock, `floating`, `decorative`, an anchor, `needsReview`, `source`, the order, and anything the settle or the layout changes. Project-wide actions (applying, updating or removing a specialization, editing or deleting a style, deleting an icon pack) record no edits either.
- **Who writes.** Only the app's store, after an operation, with the session's effective identity and the same instant as `project.updatedAt`; with no identity it writes only `at`, and an edit then drops the previous editor's name, so a change is never put on the wrong person. A model operation, the MCP and a proposal never write them: a proposal carries no authorship (the proposal `formatVersion` does not change) and `computeChanges` does not compare `created` or `edited`. The person who applies a proposal signs what it created or changed. Undo and redo restore the snapshots, authorship included.
- **The merge.** Authorship never conflicts. After a git merge, each marking and arrow takes `created` from ours, else from theirs, and `edited` from the side that changed it from the base (the later `at` when both did, ours on a tie).

**Why the version changes.** The schema of an older app strips unknown keys, so it would delete every author on save without a trace. With v31 it opens the project read-only instead.

### Migration v30 → v31

Adds nothing: the keys are absent. The file only gets the number bumped on save.

## Fields of v34 (the child's own layout)

v34 adds four optional keys to a **marking**, written right after `decorative`: the child's own layout in its parent's slot.

| Key       | Value                                 | Read by                                                                                   |
| --------- | ------------------------------------- | ----------------------------------------------------------------------------------------- |
| `align`   | `start`, `center`, `end` or `stretch` | The cross axis of a `row` or `column` slot; a `grid` or `none` slot's vertical placement. |
| `justify` | `start`, `center`, `end` or `stretch` | A `grid` or `none` slot's horizontal placement.                                           |
| `weight`  | a number greater than 0               | A `row` or `column` slot: the share of the free space along the line.                     |
| `span`    | an integer of at least 1              | A `grid` slot: how many columns the child covers.                                         |

A marking without a key has none (the key is never written as `null`; a `null` read from a file is dropped). The keys are valid on **any** marking and are read only on a materialized child of a laid-out slot; on any other marking they are kept and ignored. A value outside the set is refused by the schema.

**Why the version changes.** The schema of an older app strips unknown keys, so it would delete them on save without a trace. With v34 it opens the project read-only instead.

### Migration v33 → v34

Only the number changes; the new keys are absent.

## Fields of v35 (the weight's fill)

v35 adds one optional key to a **marking**, written right after `weight`: `weightFill`, whether a weighted child takes its whole share of the free space or only what it needs.

| Key          | Value             | Meaning                                                                                                                                                                          |
| ------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `weightFill` | `true` or `false` | `true` (the default) takes the whole share, as before; `false` takes only what the child needs and shrinks when the space runs out (Compose `Modifier.weight(w, fill = false)`). |

It qualifies `weight` and does nothing without one. A marking without the key has none (never written as `null`; `true` is stored as given). Like the v34 keys, it is valid on **any** marking, read where the weight is read and kept and ignored elsewhere. A value that is not a boolean is refused by the schema.

**Why the version changes.** As in v34: an older app strips an unknown key on save, so with v35 it opens the project read-only instead.

### Migration v34 → v35

Only the number changes; the new key is absent.

## Fields of v33 (layer icon)

v33 adds one optional key, **`icon`**, to a **free** layer (`layers[]` with `spec: null`): the icon that makes the layer a marker. It is `{ "spec": "<specId>", "name": "<icon>" }` (an icon of an applied specialization's own set) or `{ "pack": "<packId>", "name": "<icon>" }` (an icon of a project icon pack in `iconPacks`), never both; `name` follows the icon-name pattern `[a-z0-9][a-z0-9-_]*`. A layer without `icon` has no key (it is never written as `null`; a `null` read from a file is dropped). The icon is drawing only: a source that was removed, or a name the source no longer has, resolves to no marker and the stored reference stays.

A **specialization** layer never stores an icon: its `icon` comes from the applied specialization (`formatVersion` 44, see SPEC-FORMAT.md). A stored `icon` on a specialization layer is the invariant `layer-icon-on-spec`, and the mechanical repair clears it (`icon-cleared`).

**Why the version changes.** The schema of an older app strips unknown keys, so it would delete the icon on save without a trace. With v33 it opens the project read-only instead.

### Migration v32 → v33

Only the number changes; the new key is absent.

## Fields of v32 (custom table columns and tags)

v32 adds one optional key, **`columns`**, to each annotation (`annotations[]`) and to each style (`styles[]`), and a new kind of row in a `table` field: the **section row**. It serves a `table` field that the specialization declares with `customColumns: true` (see SPEC-FORMAT.md, "Value types"): the user adds, renames, retypes, moves and removes the columns of that table in each annotation, and a style may set a list for the annotations that follow it.

```json
{
  "id": "A1",
  "columns": {
    "items": [
      { "id": "name", "name": "Item", "type": "string" },
      { "id": "cqty1", "name": "Quantity", "type": "number" },
      { "id": "cdone", "name": "Done", "type": "boolean" }
    ]
  },
  "values": {
    "items": [
      { "_id": "R1", "name": "Wood", "cqty1": 4, "cdone": true },
      { "_id": "R2", "_section": "Hardware" },
      { "_id": "R3", "name": "Nails", "cqty1": 100 }
    ]
  }
}
```

- **`columns`** is an object from the field key of a `customColumns` table to its list of columns, each `{ "id", "name", "type" }`. `id` is the key of the column's cells in every row (never `_id` or `_section`, unique in the list); `name` is trimmed, not empty and unique in the list ignoring case; `type` is `string`, `number` or `boolean`. The list is never empty. An empty list or an empty object is read as absent and never written.
- **Which list a table uses.** The annotation's own `columns[fieldKey]`; else, for an annotation that follows a style which sets one, the style's; else the columns the specialization declares. A declared column marked `fixed` keeps its place and its `required` through the lists above: it cannot be renamed, retyped or removed, and a list that drops it is the invariant `columns-fixed-missing`. Applying a style that sets a list, resetting a style field or detaching the style drops or copies the annotation's own list accordingly.
- **Section row.** A row `{ "_id", "_section": "<title>" }` with no cells titles the rows after it, up to the next section row. It is only valid in a `customColumns` table declared with `sections: true`; it does not count as a row for `required` or for a row label, and a reader skips it.
- **Cells.** A cell is the value of its column's `type`. Retyping a column converts each cell (`number`: `.` or `,` as the decimal separator; `boolean`: `true`/`yes`/`1` and `false`/`no`/`0`, without case or accent; `string`: the text form); a cell that does not convert keeps its value and becomes the pending item `column-type`. A cell under a column that no longer exists becomes a pending item too.
- **Order.** `columns` is the last key of the annotation, and on a style it follows `values`.
- **Invariants** (reported, never repaired): `columns-id` (a repeated or reserved id), `columns-name` (an empty or repeated name) and `columns-fixed-missing`.

**Why the version changes.** The schema of an older app strips unknown keys, so it would delete the user's columns on save without a trace. With v32 it opens the project read-only instead.

### Tags (`tags`, v32)

v32 also adds an optional key at the root of `mapping.json`, **`tags`**: the tags of the project's tag sets, written after `iconPacks` and before `pages`. A **tag set** is the name a `tagSet` field of a specialization cites in its `set`; a set has no entity (it exists while a field cites it or a tag holds it).

```json
"tags": [
  { "id": "…", "set": "topics", "name": "Urgent", "color": "#D32F2F" },
  { "id": "…", "set": "topics", "name": "Later", "color": "#1976D2", "icon": "check", "description": "…" }
]
```

- **Fields.** `id` (unique), `set` (`[a-z0-9][a-z0-9-]*`), `name`, `color` (`#RRGGBB`), and the optional `icon` (an `icon` value: a name of the library's set or `<pack>:<name>`) and `description`, written in that order and only when set. An empty list or an absent key means no tags; an empty list is never written.
- **Name.** Trimmed, not empty and unique in its set without regard to case; the same name may exist in two sets.
- **The value.** A `tagSet` field's value in an annotation's `values` is a list of tag ids, unique, in the order they were added, never written empty. An id that is not a tag of the field's set stays stored and is the `unknown-tag` pending item (nothing is lost; the tags of a project that the value came from, for instance, are not in this one).
- **Operations** (`src/model/tags.ts`): create (the color is the first palette color the set does not use, starting over when all are used), assign, unassign, rename (to a name another tag of the set already has it merges: that tag's markings move to the existing tag, with no duplicates, and the renamed one leaves the set), recolor, icon, description, and delete (removes the id from every value). The usage count is the number of annotations whose value holds the id.
- **Invariants** (reported, never repaired): `tags-id`, `tags-set`, `tags-name`, `tags-color`, `tags-icon`.

### Migration v31 → v32

Adds nothing: the keys are absent. The file only gets the number bumped on save (in folder mode the original goes first to `backups/`, as in any migration).

## Fields of v36 (mirror containers)

v36 adds one optional key to a **container**, written last (after `variantGroup`): **`mirrorOf`**, the id of the **original** container that this one, the **mirror**, repeats. Only a mirror has the key; `null` and `""` read as absent and are never written.

```json
{
  "id": "I2",
  "name": null,
  "file": null,
  "width": 412,
  "height": 915,
  "placement": { "x": 512, "y": 0, "scale": 1 },
  "parentId": null,
  "pageId": "P1",
  "markingColor": null,
  "locked": false,
  "source": null,
  "background": null,
  "mirrorOf": "I1"
}
```

- **Content.** A mirror stores `file: null` and `background: null`: its image or background is the original's.
- **Copied from the original**: `width`, `height`, `density`, `direction`, `drawingMode` and `classes`, each absent when the original's is, so a reader of a single container keeps working.
- **Its own**: `id`, `name`, `placement`, `pageId`, `parentId`, `markingColor`, `locked` and `source`. It may be on another page than the original.
- **Markings.** A mirror holds only its own markings, over the mirrored content (a dialog, a snackbar, a scrim); the original's markings are never copied into it.
- **No chain and no variant.** The original is not a mirror, and a mirror is in no variant group.
- **Invariants** (all repaired, see "Inconsistent files"): `mirror-missing`, `mirror-self`, `mirror-of-mirror`, `mirror-content`, `mirror-settings` and `mirror-variant`. `mirror-content` and `mirror-variant` are reported when the original exists, and `mirror-settings` when it is also not a mirror.

**Why the version changes.** An older app strips an unknown key on save, so it would delete `mirrorOf` and leave an empty container; with v36 it opens the project read-only instead.

### Migration v35 → v36

Only the number changes; the new key is absent.

## Migration

v1 files are migrated on opening: every image gets `name: null` and every annotation gets
`inherit: false` and `parentAnnotationId: null`. v2 files get `markingColor: null` on each image.
v3 files get `specializations: []`, `spec: null` on each layer, `type: null` and
`values: null` on each annotation and a new `id` on each pair. v4 files get `locked: false` on each
image and each marking. v5 files get `revision: 0`. v6 files get `platformRepos: {}`.
v7 files get `source: null` on each image and each marking. v8 files lose the values of the
`codeRef` fields, by the type declared in the specialization copy (see "Fields of v9"). v9 files
get `background: null` on each image (see "Fields of v10"). v10 files lose the `urlTemplate` of
each `platformRepos` entry, and an entry that only had it goes away (see "Fields of v11"). v11 files swap `images` for `containers` and `imageId` for `containerId` (see "Fields of v12"). v12 files lose `inherit` from each annotation and gain `floating: false` on each marking, `parentId: null` on each container and `arrows: []` at the root (see "Fields of v13"). v13 files gain `parentRole: null` on each annotation and `docRepos: {}` at the root (see "Fields of v14"). v14 files only get the number bumped (see "Fields of v15"). v15 files gain `project.id` (a new UUID), `perspectives: []` and `arrivals: []` (see "Fields of v16"). v16 files only get the number bumped (see "Fields of v17"). v17 files only get the number bumped (see "Fields of v18"). v18 files only get the number bumped (see "Fields of v19"). v19 files only get the number bumped (see "Fields of v20"). v20 files gain `pages` (one page) and the `pageId` of each container and canvas marking (see "Fields of v21"). v21 files only get the number bumped (see "Fields of v22"). v22 files only get the number bumped (see "Fields of v23"). v23 files turn the string `drawingMode` of the project and of each container into the map `{ "mode": <string> }` (see "Fields of v24"). v24 files only get the number bumped (see "Fields of v25"). v25 files only get the number bumped (see "Fields of v26"). v26 files only get the number bumped (see "Fields of v27"). v27 files only get the number bumped (see "Fields of v28"). v28 files lose `hiddenLayers` from each perspective and the free layers no annotation uses (see "Fields of v29"). v29 files only get the number bumped; the new keys are absent (see "Fields of v30"). v30 files only get the number bumped; the new keys are absent (see "Fields of v31"). v31 files only get the number bumped; the new keys are absent (see "Fields of v32"). v32 files only get the number bumped; the new key is absent (see "Fields of v33"). v33 files only get the number bumped; the new keys are absent (see "Fields of v34"). v34 files only get the number bumped; the new key is absent (see "Fields of v35"). v35 files only get the number bumped; the new key is absent (see "Fields of v36 (mirror containers)"). On save, the
file becomes v36 (and, in folder mode, the original goes first to `backups/`, as in any
migration).
Files of a newer version open read-only (an older app opens a v36 project read-only).
