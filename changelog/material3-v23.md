# Material 3 delivery: icon fields, slots, usage, design — [Não lançado] (épico `epic/material3-v23`, PR #5354, MCP 0.131.0, schema v32, spec format v43)

## Adicionado

- `usage` on 27 types of `material3-compose` (11 layout, 3 content and `top-app-bar` to `icon-button`): `when`, `whenNot`, `aliases` and `related`, plus `emphasis` on `button` (by `style`), `fab` and `extended-fab`, so `search_components` tells when to pick each one (phase C1, #3634).
- `material3-compose` declares its `design` section (the 15 type roles, the screen margin by window class 16/24/24 and the primary actions: `fab`, `extended-fab` and the filled `button`) and `topics` on `foundations` and `conventions`; `get_design_guidance` and `audit_container` read them as `declared` (D1, #5351).
- **Generic format resources (A1, #5340):** specialization `formatVersion` 43 allows a `map-values` step into a field that became an `icon`, a `null` translation in `code.<platform>.values` (the argument is left out), one argument per parameter (the first field with a value) and `{hex}` in `formats` on a `color` field; `get_code_hints` follows, and libraries of version 42 or lower give the same hints as before.
- _(each phase adds its item)_
