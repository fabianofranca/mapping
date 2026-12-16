# Material 3 delivery: icon fields, slots, usage, design — [Não lançado] (épico `epic/material3-v23`, PR #5354, MCP 0.131.0, schema v32, spec format v43)

## Adicionado

- `usage` on 27 types of `material3-compose` (11 layout, 3 content and `top-app-bar` to `icon-button`): `when`, `whenNot`, `aliases` and `related`, plus `emphasis` on `button` (by `style`), `fab` and `extended-fab`, so `search_components` tells when to pick each one (phase C1, #3634).
- `material3-compose` declares its `design` section (the 15 type roles, the screen margin by window class 16/24/24 and the primary actions: `fab`, `extended-fab` and the filled `button`) and `topics` on `foundations` and `conventions`; `get_design_guidance` and `audit_container` read them as `declared` (D1, #5351).
- `usage` on the other 23 types of `material3-compose` (`icon-toggle-button` to `swipe-to-dismiss`): every one of the library's 50 types declares when to use it, and 21 purpose questions ("the main action of the screen" → `fab`, "confirm a destructive action" → `alert-dialog`, …) return the expected type first (phase C2, #5350).
