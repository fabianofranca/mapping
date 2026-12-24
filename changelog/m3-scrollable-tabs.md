# Material 3 scrollable tabs honor minTabWidth — [Não lançado] (épico `epic/m3-scrollable-tabs`, PR #5908, MCP 0.143.0, schema v35)

## Alterado

- A component slot's `layout.scroll` also takes a condition on the instance's fields, so one slot can scroll in some styles and not in others (component `formatVersion` 8).
- Material 3 (Compose) library `version` 28: `Row` with `horizontalScroll` and `Column` with `verticalScroll` set to `true` scroll, so their children are no longer cut.

## Corrigido

- Material 3 scrollable tab rows keep `minTabWidth` and `edgePadding` on both sides, as Compose does, instead of cutting the tabs to the space left.
