# Material 3 delivery: icon fields, slots, usage, design — [Não lançado] (épico `epic/material3-v23`, PR #5354, MCP 0.131.0, schema v32, spec format v43)

## Adicionado

- `material3-compose` library (B1 of #5319): `card`, `list-item`, `alert-dialog` and `navigation-drawer` get content slots, so child markings sit inside them and `get_code_hints` writes them in the Compose parameter. `card` gets `content`, below the text fields; `list-item` gets `leading` and `trailing` (`max: 1`, `leadingContent` and `trailingContent`), which draw `leadingImage`/`leadingIcon` and `trailingContent`/`trailingIcon` while empty; `alert-dialog` gets `content` (`text`), which draws the `text` field while empty; `navigation-drawer` gets `content` (`drawerContent`), below the items in the sheet. An empty slot takes no room, and existing projects and the four types without children draw as before (raster reference). `docs/conventions.md` "Slots" and the four type documents describe them.
