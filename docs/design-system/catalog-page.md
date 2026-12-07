# Catalog page: the wheel scrolls the Catalog window list — [Não lançado] (épico `epic/catalog-page`)

## Pendências

- **Catalog window layout (CP1, #4365):** `.catalog-window` fills `.tool-window-body` (flex column, `height: 100%`, `min-height: 0`); its tab panel (`.catalog-window-panel`) takes the rest (`flex: 1`, `min-height: 0`). Components tab: only `.catalog-list-scroll` scrolls. Palette tab: the panel scrolls (`overflow-y: auto`). No new token.
