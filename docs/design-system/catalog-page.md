# Catalog page: the wheel scrolls the Catalog window list — [Não lançado] (épico `epic/catalog-page`)

## Pendências

- **Catalog window layout (CP1, #4365):** `.catalog-window` fills `.tool-window-body` (flex column, `height: 100%`, `min-height: 0`); its tab panel (`.catalog-window-panel`) takes the rest (`flex: 1`, `min-height: 0`). Components tab: only `.catalog-list-scroll` scrolls. Palette tab: the panel scrolls (`overflow-y: auto`). No new token.
- **Catalog page sections (CP3, #4367):** the sections of the component page come from the library's `catalogPage` (default: Document, Properties, Code, Sources, Gallery, Playground), and an empty one is not rendered, so the page has no `muted` empty-state paragraph. The Mode selector uses the existing `.catalog-gallery-heading` row, now also in the Playground's heading when it comes first. No new token.
