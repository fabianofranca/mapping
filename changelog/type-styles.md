# Type styles — [Não lançado] (épico `epic/type-styles`, PR #4283, MCP 0.104.0 (minor, provisional), schema v30)

## Adicionado

- Stage #4147 in progress: details are filled in as the phases land.
- **Specialization format 31 (phase TS1):** two new field types, `color` (a `#RRGGBB` text) and `icon` (the name of an icon of the library's set), valid as a `table` column type too; `appearance` on a field (`true` linked in a style, `false` copied; without it `enum`, `number`, `color` and `icon` are linked and `string`, `date` and `table` are copied); and example `styles` on an annotation type (`[{ name, description?, values }]`). The Details panel edits a `color` field with a swatch and a hex field and an `icon` field with a picker. A library that uses any of them declares `formatVersion` 31 (earlier versions are accepted unchanged); `validate_library` warns about an `icon` default or style value that is not in the icon set. See `docs/SPEC-FORMAT.md` and the `spec-author` skill.

## Alterado

- The `dist/index.html` ceiling went up 32 KiB, from 3,260,416 to 3,293,184 bytes, by the budget rule; above the limits, `bug` #4315 for the owner to review.
