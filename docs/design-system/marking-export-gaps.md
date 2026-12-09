# Stage: export one marking and migrate across versions without entries — `scope: "marking"` on file formats with `marking` in `export_format` and the app, and a `migrations` chain that skips versions without entries (MCP minor) — [Não lançado] (épico `epic/marking-export-gaps`)

## Pendências

- **Export in a format dialog (MX3, #4555):** a `marking` format replaces the container picker with a read-only line, "Marking: <label>" (`muted` paragraph), and, with no marking selected, a `notice` paragraph ("Select one marking on the canvas to export it in this format.") with Export disabled. Existing classes and controls only; no new token.
