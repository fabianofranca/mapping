# Type styles — [Não lançado] (épico `epic/type-styles`, PR #4283, MCP 0.104.0 (minor, provisional), schema v30)

## Adicionado

- Stage #4147 in progress: details are filled in as the phases land.
- **Specialization format 31 (phase TS1):** two new field types, `color` (a `#RRGGBB` text) and `icon` (the name of an icon of the library's set), valid as a `table` column type too; `appearance` on a field (`true` linked in a style, `false` copied; without it `enum`, `number`, `color` and `icon` are linked and `string`, `date` and `table` are copied); and example `styles` on an annotation type (`[{ name, description?, values }]`). The Details panel edits a `color` field with a swatch and a hex field and an `icon` field with a picker. A library that uses any of them declares `formatVersion` 31 (earlier versions are accepted unchanged); `validate_library` warns about an `icon` default or style value that is not in the icon set. See `docs/SPEC-FORMAT.md` and the `spec-author` skill.
- **Schema 30 and the style model (phase TS2):** the project now holds type styles and icon packs: root `styles` (`{ id, name, type, values }`) and `iconPacks` (`{ id, name, file }`), each absent when empty, and `annotation.style` (a style id of the annotation's type). New model operations create, edit, delete, apply, detach and reset styles, and `resolvedValues` reads an annotation's meaning (a linked field the annotation stores empty follows its style); the invariants (unique ids and names, no `ref` field, a style of the annotation's own type) have a repair that drops a wrong link, and library migrations and `removeSpecialization`/`renameSpecialization` keep the styles in step. An older app opens a v30 project read-only. The test scripts (`docs/TESTING.md`) use schema 30. See `docs/FORMAT.md`, "Fields of v30".

## Alterado

- The `dist/index.html` ceiling went up 32 KiB, from 3,260,416 to 3,293,184 bytes, by the budget rule; above the limits, `bug` #4315 for the owner to review.
- The `dist/index.html` ceiling went up 16 KiB, from 3,293,184 to 3,309,568 bytes, by the budget rule (phase TS2); above the limits, `bug` #4327 for the owner to review.
