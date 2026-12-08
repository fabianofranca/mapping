# Stage: export one marking and migrate across versions without entries — `scope: "marking"` on file formats with `marking` in `export_format` and the app, and a `migrations` chain that skips versions without entries (MCP minor) — [Não lançado] (épico `epic/marking-export-gaps`, PR #4642, MCP 0.113.0, schema v30 unchanged)

## Adicionado

- Specializations: `scope: "marking"` on a file format (`formatVersion` 37; before it the error is `only allowed with formatVersion 37`, at `fileFormats[i].scope`). The plugin gets the projection of one marking and its descendants, with `target.marking`; the library validator round-trips the example on the first root marking that holds an annotation of the specialization (#4555, MX1).

## Alterado

- Stage in progress (#4555): export of one marking (`scope: "marking"`) in file formats, in `export_format` and in the app, and a `migrations` chain that skips versions without entries. The entries of each phase are added as the phases land.
