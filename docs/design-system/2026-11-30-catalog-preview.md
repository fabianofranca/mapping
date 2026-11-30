# Library catalog preview — 2026-11-30 (épico `epic/catalog-preview`)

## Pendências

- `NoticeBadge`: `TypeNoticeBadge` carries only the type's own notices (its tooltip too); a field's or column's notice stays on its row of the Catalog page (CP1, #3302).
- `CatalogPage`: the Properties table's Key, Type and Required take their content width on one line; Label and Default take their content width and wrap between words; Options asks for 20 % and Description for 45 %, but with the no-break rule Description gets about 31 % at 1280 px (the 45 % goal waits for the owner's decision in #3388) (CP1, #3302; CL1, #3382).
- `CatalogPage`: the component page's key-value cells (`.catalog-kv` `dt` and `dd`) take `min-width: 0` and `overflow-wrap: anywhere`, so the page has no horizontal scroll at the 900 px minimum window (CL1, #3382).
- `CatalogPage`: the image frame no longer scrolls (`overflow: hidden`); `PreviewImage` shows the image at its logical width, capped by the frame, with the **View at 100%** `IconButton` (`maximize`) at the frame's top-end corner on hover and focus (always visible under `@media (hover: none)`), and a dialog with the image at 100 % (CP5, #3306).
- `color-preview-surface` token (`#FFFFFF` in light and dark): the Catalog image frame's background when the library has no surface; the frame no longer reads `--color-surface` (CP6, #3307).
- `CatalogPage`: the **Mode** `Segmented` (`sun`/`moon` icons, label **Mode**) in the Gallery's heading row, only with 2 or more modes, and the frame painted with the drawn mode's surface through the `style` object (CP6, #3307).
- `CatalogPage`: the Gallery and the Playground draw three dashed sample blocks (`unknown` `slot` nodes, the renderer's empty-slot outline in the theme's palette) in an empty layout container, laid out by its slot (CP7, #3308).

## Sincronização

Gravado no artefato **Mapping** on 2026-11-30: version 128 (content in version 127, index last in version 128, `lastChange` by Claude via "Claude Code (epic catalog-preview)"). All seven items of `## Pendências` were applied; the type's runtime moved to a newer release while writing, which only delayed the first publish (nothing of the DS content was lost).

- `components/NoticeBadge/README.md` and `preview.html`: `TypeNoticeBadge` shows the highest-severity notice among the type's own and its tooltip lists only those; the field's or column's notice stays on its row (Details example tooltip corrected).
- `components/CatalogWindow/README.md`: the badge tooltip lists the type's own notices.
- `components/CatalogPage/README.md`: props and `mode`/`onModeChange`; Properties table widths (`.catalog-props`, Description about 31 % at 1280 px, 45 % waiting for #3388); `.catalog-kv` `min-width: 0` and `overflow-wrap: anywhere`; new paragraphs "Image frame", "View at 100%", "Mode" and "Structure preview (empty container)"; the Aviso and File formats paragraphs and the "In the code" line updated.
- `components/CatalogPage/preview.html`: Properties tables with `.catalog-props`, frames without scroll at the logical width, gallery heading with the Mode `Segmented`, and new states (Light and Dark gallery with View at 100%, the 100 % dialog, structure samples in row and column, empty frame on `color-surface`); card height 4880 to 6200.
- `components/ComponentDrawing/README.md`: one sentence saying the Catalog draws the slot outline in the structure samples.
- `tokens.json`: new `color-preview-surface` (`#FFFFFF` in light and dark) with its usage note; `README.md` (Color paragraph) names it.
- `Contraste.md`: new section on the Catalog preview with the pairs on the preview surface in light and dark. It records a code defect, not fixed here: the **View at 100%** `IconButton` has no background of its own and reads 1.21:1 (icon `color-text` on the white frame) at rest in the dark theme, always visible under `@media (hover: none)`; the owner decides the fix in the code. The dashed sample outline is 1.78:1 (decorative).

## Ficou sem gravar

- The `CatalogScreen` preview (`components/CatalogScreen/preview.html`) still draws the old Gallery and Playground frames (`color-canvas-bg` background, `zoom: 0.5`, scrolling) and has no Mode selector. Motivo: `components/bundle.css` is shared by every preview and still holds the old `.catalog-image-frame` and `.catalog-image` rules; changing it would restyle other previews without checking them, so the new rules live in the `CatalogPage` preview `<style>` only (the existing practice for previews that declare their own classes), and the `CatalogScreen` preview was not redrawn in this write.
