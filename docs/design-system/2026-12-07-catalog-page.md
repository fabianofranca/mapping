# Catalog page: the wheel scrolls the Catalog window list — 2026-12-07 (épico `epic/catalog-page`)

## Pendências

- **Catalog window layout (CP1, #4365):** `.catalog-window` fills `.tool-window-body` (flex column, `height: 100%`, `min-height: 0`); its tab panel (`.catalog-window-panel`) takes the rest (`flex: 1`, `min-height: 0`). Components tab: only `.catalog-list-scroll` scrolls. Palette tab: the panel scrolls (`overflow-y: auto`). No new token.
- **Catalog page sections (CP3, #4367):** the sections of the component page come from the library's `catalogPage` (default: Document, Properties, Code, Sources, Gallery, Playground), and an empty one is not rendered, so the page has no `muted` empty-state paragraph. The Mode selector uses the existing `.catalog-gallery-heading` row, now also in the Playground's heading when it comes first. No new token.
- **Maximize the Catalog page (CP4, #4368):** `Dialog` gains `headerActions` (controls grouped with the close button on the right of the header) and the `max` size (`dialog-max`: the app window minus `--space-4` on each side). In the Catalog window's list layout an `IconButton` (`maximize` / `minimize`) toggles it. Maximized, a component page shows the "On this page" index: a `nav` of ghost `sm` `Button`s, one per shown section, sticky at the top of the dialog body (the body stays the only scroller); a click scrolls the section heading to the top and focuses it. New token `size-catalog-index` (200px).
- **Catalog window and maximized dialog fixes (CL1, #4523):** the Catalog window no longer overflows horizontally at its minimum width (the search field and component rows shrink with `min-width: 0`); in the maximized dialog the "On this page" index sticks below the notice through the new CSS variable `--catalog-notice-offset` (a runtime layout variable set from the notice's measured height, not a design token).

## Sincronização

Not written to the artifact: the epic's closing could not open the **Mapping** artifact (`https://claude.ai/artifact/HEoYNh91CqK1YDDpjXBxi9`). `Artifact` `list` (scope `files`) and `read` both failed with "artifact not found — it may have been deleted, or it has not been shared with you" (the first attempt also returned a classifier note: the lookup got HTTP 404). Every item of `## Pendências` is therefore left for a later write.

## Ficou sem gravar

- **CatalogWindow layout (CP1):** the flex column, `.catalog-window-panel` scrolling rules and the Palette tab scroll. Motivo: the artifact could not be opened (not found / not shared with the account of this session), so neither the guide nor the preview could be read or published.
- **CatalogPage sections (CP3):** sections in the library's `catalogPage` order, empty sections not rendered, Mode selector in the first shown Gallery or Playground heading. Motivo: same, the artifact could not be opened.
- **Maximize and "On this page" index (CP4):** `Dialog` `headerActions` and `max` size, the maximize `IconButton`, the sticky index `nav` and the token `size-catalog-index` (200px) in `tokens.json`. Motivo: same, the artifact could not be opened.
- **CL1 fixes (#4523):** the minimum-width overflow and the notice offset of the sticky index. Motivo: same, the artifact could not be opened.
