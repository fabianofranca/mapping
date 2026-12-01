# Arrow layout per perspective — 2026-12-01 (épico `epic/arrow-layout-perspectives`)

## Pendências

- **Details, Arrow section:** a **Layout** property line (text "Follows Full" or "Own to this perspective") with a small `Button` **Use Full's layout** beside it, shown only with a perspective open (the button only with an own layout; disabled when the arrow is locked or the project read-only). Existing controls only (`Property`, `Button`).
- **Arrow context menu:** the item **Use Full's layout** after the styles, only where the arrow has its own layout; disabled like the styles. Existing menu item pattern.
- **Menu, opening direction (CL1.1):** `MenuPopover` (`src/ui/MenuPopover.tsx`, `.menu-list-up` in `src/theme/editor.css`) opens its list upward when it would cross the bottom of the visible area and there is room above; otherwise it scrolls into view. Seen in "Send to perspective…". No new token.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-01: version 131 (content and index in one publish, index last, `lastChange` by Claude via "Claude Code (epic arrow-layout-perspectives)"). All three items of `## Pendências` were applied; nothing was deleted and no token or icon changed. The guides and previews are in the artifact's language (pt-BR). The two changed previews were rendered in a local headless Chromium, light and dark, at 1100 px: no console error and no horizontal scroll.

- `components/ArrowPanel/README.md`: the **Layout** paragraph (the `Property` line only with a perspective open; the texts "Follows Full" and "Own to this perspective"; the small `Button` **Use Full's layout** only with an own layout, below the text like Origem and Destino; one undo entry; disabled when locked, read-only or in View, with the "Available in Edit" `title` in View); the consumer sentence and the read-only state mention it.
- `components/ArrowPanel/preview.html`: three new cards (open perspective without own layout, with own layout, and with the arrow locked), built from the existing markup and the classes already in `bundle.css`; card height 1480 to 1860.
- `components/Menu/README.md`: the arrow canvas-menu sentence lists **Use Full's layout** (`arrow.canvasMenu.useFull`, only in an open perspective where the arrow has its own layout, disabled like the styles) and the Cite item that was missing; a short "Opens upward (`MenuPopover`)" paragraph with the `.menu-list-up` values and the scroll-into-view fallback; `.menu-list-up` in the code list.
- `components/Menu/preview.html`: one new card, "Arrow with its own layout, in an open perspective", next to the existing arrow card (which shows Full, where the item does not exist); card height unchanged at 3042.
- `design-system.json`: only `lastChange` changed.

## Ficou sem gravar

- The disabled "Available in Edit" state of the Layout button has no preview. Motivo: it is a native `title`, which a static preview cannot show; the locked card shows the disabled look and the guide states the View case.
- A preview of the upward opening of `MenuPopover` (it is guide-only). Motivo: it depends on the geometry of the panel's scrolling body, and `components/bundle.css` has no `.menu-list-up` rule; declaring it in a preview would only fake the geometry, and `bundle.css` is shared by every preview and was not changed in this write.
- Stale wording noticed and not touched: the Menu guide and the PerspectivePicker, PerspectivesSection and Menu previews still say "Principal" where the app's strings say "Completa", and the Menu preview's existing arrow card lacks the Cite item. Motivo: it predates this epic and the closing touches only what the delivery changed; the `Arrow` and `PerspectivesSection` guides were not read for mentions of Layout.
