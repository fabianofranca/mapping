# Library format requests — [Não lançado] (épico `epic/library-format-requests`, PR #5260, MCP 0.129.0, schema v30, spec format 42 provisional)

## Adicionado

- `values` on an `icon` field of a specialization (spec `formatVersion` 42, provisional): `sources[].values` maps an origin value to an icon name and `code.<platform>.values` (base and `variants` cases) maps an icon name to code text; `get_code_hints` translates an icon value through it, and `validate_library` warns about a name outside the icon set (MCP 0.129.0, provisional).

## Alterado

- An `enum` of icon names that becomes an `icon` field or column is now a compatible change (`enum-to-icon`, from spec `formatVersion` 42): no `fill-field` step and no loss; below 42, or with an option that is not an icon name, it stays a `field-type` break. The spec `formatVersion` (42) and the MCP version (0.129.0) are provisional until the closing.
- Provisional entry: each phase adds its item here.
