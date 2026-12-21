# Material 3 like Compose — [Não lançado] (épico `epic/m3-compose-parity`, PR #5676, MCP 0.138.0, schema v34 unchanged)

## Adicionado

- Material 3 (Compose) library version 26 (B1 of #5493): the 21 `weight` fields moved to the marking's own `weight`; the width/height option `fill` is now `fillMaxWidth`/`fillMaxHeight` (drawn as `fill-max`); `scroll` is `horizontalScroll`/`verticalScroll`; `spacing`, `contentPadding` and `minColumnWidth` follow Compose's names (`horizontalArrangementSpacedBy`, `contentPaddingHorizontal`, `minSize`, ...); every field label equals its key; `platforms[].layout` writes `Modifier.weight(...)`. Projects at versions 23 to 25 update with no loss (`migrations` 23→26, 24→26, 25→26).
- Component format 6 (`component (provisional)`): `{ "$field": "$slot.<name>" }` reads what the nearest ancestor marking's slot `provide` offers by name (a number, a text or a color); with none, the `default` applies. The drawing, Arrange, `fit_marking` and the creation measure read it, and only the children that read a changed name redraw. `$provided` stays a color read (A2 of #5493).
