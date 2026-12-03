# Catalog: contrast of the View at 100% button in the dark theme — 2026-12-03 (épico `epic/catalog-expand-contrast`)

## Pendências

- `Contraste.md`: add the pair `border-control` over `preview-surface` (3:1; 3.73 light app, 4.74 dark app) and replace the Catalog preview note (the 1.21:1 recorded by CP5 of #3300) with the chip: `View at 100%` has a `color-surface` background and a `color-border-control` border.
- `CatalogPage` guide and preview: if they show or describe the View at 100% button, show the chip (to check at the closing).

## Sincronização

Gravado no artefato **Mapping** on 2026-12-03: version 136 (content and index in one publish, index last, `lastChange` by Claude via "Claude Code (epic catalog-expand-contrast)"). Both items of `## Pendências` were applied; no token or icon changed and nothing was deleted. Written in the artifact's language (pt-BR):

- `Contraste.md`, the "Catalog preview" section: the pair `color-border-control` over `color-preview-surface` (3.73 light, 4.74 dark) now names the chip border; the icon row is `color-text` over `color-surface` (16.56 / 13.56); the "pair that fails" paragraph is replaced by a **Ver a 100%** paragraph describing the chip (the 1.21:1 pair no longer exists).
- `components/CatalogPage/README.md`: the **Ver a 100%** paragraph says the button is a chip (`color-surface` background, `color-border-control` border, the IconButton's hover and pressed); the column-width sentence now says Options 5 % (wrapping anywhere) and Description 50 %, reaching the 45 % floor with `space-1` cell padding (the "31 % until #3388" note is gone).
- `components/CatalogPage/preview.html`: the inline CSS carries the chip rule, the new Properties column widths and cell padding, and the dark-frame card caption describes the chip.
- `design-system.json`: only `lastChange` changed.

## Ficou sem gravar

None. The guides and previews are checked by reading, not rendered in a browser.
