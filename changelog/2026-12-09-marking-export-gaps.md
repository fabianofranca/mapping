# Stage: export one marking and migrate across versions without entries — `scope: "marking"` on file formats with `marking` in `export_format` and the app, and a `migrations` chain that skips versions without entries (MCP minor) — 2026-12-09 (épico `epic/marking-export-gaps`, PR #4642, MCP 0.113.0, schema v30 unchanged)

## Adicionado

- Specializations: `scope: "marking"` on a file format (`formatVersion` 37; before it the error is `only allowed with formatVersion 37`, at `fileFormats[i].scope`). The plugin gets the projection of one marking and its descendants, with `target.marking`; the library validator round-trips the example on the first root marking that holds an annotation of the specialization (#4555, MX1).
- MCP: `export_format` takes `marking` for a format of scope `marking` (reference, code or a unique name; `ambiguous-ref`, `wrong-kind` and `not-found` errors; the file is named by the marking), and `import_format` of such a format runs with no target (#4555, MX2).
- `plan_library_update` reports `skippedVersions` (`[{ from, to }]`, `[]` without a gap), the update dialog shows the skipped versions, and the `spec-missing-migrations` error carries them (stage #4555, MG1).
- App: Export in a format with a `marking` format shows a read-only "Marking: <label>" line for the selected marking (no container picker), disables Export with a notice when no marking is selected, and names the file by the marking's name; the Catalog's File formats page names the scope "One marking and its descendants" (stage #4555, MX3).
- Test script R110 (Exporting one marking and updating across versions without migrations): 16 steps over `tests/fixtures/marking-export` and `tests/fixtures/migration-gap` (the format and its `formatVersion` gate, `export_format` with `marking`, the Export in a format dialog, the Catalog's scope label, `plan_library_update` with `skippedVersions` and the update dialog), in block 6 of the full round (stage #4555, MT).

## Alterado

- A library update across versions without `migrations` entries is accepted when the entries declared after them cover every break between the applied copy and the new version, and the steps after the gap now run; a break they leave uncovered is still refused (stage #4555, MG1; no new `formatVersion`).
- MCP: `export_format` with a `marking` of scope `marking` takes a name that only one marking has before the short codes and references, so a short name such as `B` is no longer `ambiguous-ref` against the ids that start with it, and a name that reads like a reference of another kind (`i/o`) is still a name (found by the closing review of #4555).
