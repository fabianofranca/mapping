# Stage: export one marking and migrate across versions without entries — `scope: "marking"` on file formats with `marking` in `export_format` and the app, and a `migrations` chain that skips versions without entries (MCP minor) — 2026-12-09 (épico `epic/marking-export-gaps`)

## Pendências

- **Export in a format dialog (MX3, #4555):** a `marking` format replaces the container picker with a read-only line, "Marking: <label>" (`muted` paragraph), and, with no marking selected, a `notice` paragraph ("Select one marking on the canvas to export it in this format.") with Export disabled. Existing classes and controls only; no new token.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-09: version 159. The pending item was applied in one publish, with the index last (`lastChange` filled in); no token, control or icon was added, and no DS file was deleted. It was checked against the code first (`FormatExportDialog.tsx`, `formatDialogParts.tsx`, and the `format.export.marking` and `format.export.markingNone` keys of `src/i18n/en-US.ts` and `pt-BR.ts`).

- **MX3, Export in a format dialog:** the `ConfirmDialogs` guide describes the `marking` scope (a read-only `muted` line "Marking: <label>" in place of the container `Select`; with no marking selected, a `notice` paragraph and Export disabled) and the new disabling rule, and its preview has two new cards (marking selected; no marking selected, Export disabled), with the card height raised from 5300 to 6000 (estimated, not seen in a browser). Only existing classes (`muted`, `notice`, `button-primary`); contrast checked from `tokens.json` in both themes: `notice` text on its ground 5.41:1 (light) and 9.24:1 (dark), `muted` text on the dialog surface 6.00:1 (light) and 6.39:1 (dark).

## Ficou sem gravar

None.
