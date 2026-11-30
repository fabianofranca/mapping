# Library catalog preview — [Não lançado] (épico `epic/catalog-preview`)

## Pendências

- `NoticeBadge`: `TypeNoticeBadge` carries only the type's own notices (its tooltip too); a field's or column's notice stays on its row of the Catalog page (CP1, #3302).
- `CatalogPage`: the Properties table gives Options 20 % and Description 45 % of the width; Key, Type and Required take their content width on one line; Label and Default take their content width and wrap between words (CP1, #3302).
- `CatalogPage`: the image frame no longer scrolls (`overflow: hidden`); `PreviewImage` shows the image at its logical width, capped by the frame, with the **View at 100%** `IconButton` (`maximize`) at the frame's top-end corner on hover and focus (always visible under `@media (hover: none)`), and a dialog with the image at 100 % (CP5, #3306).
- `color-preview-surface` token (`#FFFFFF` in light and dark): the Catalog image frame's background when the library has no surface; the frame no longer reads `--color-surface` (CP6, #3307).
- `CatalogPage`: the **Mode** `Segmented` (`sun`/`moon` icons, label **Mode**) in the Gallery's heading row, only with 2 or more modes, and the frame painted with the drawn mode's surface through the `style` object (CP6, #3307).
- `CatalogPage`: the Gallery and the Playground draw three dashed sample blocks (`unknown` `slot` nodes, the renderer's empty-slot outline in the theme's palette) in an empty layout container, laid out by its slot (CP7, #3308).
