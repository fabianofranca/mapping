# Arrows in the MCP drawings and the viewer — [Não lançado] (épico `epic/mcp-viewer-arrows`)

## Pendências

- `ARROW_PALETTE` (MV1, `src/model/arrowPalette.ts`) mirrors the canvas arrow tokens for drawings outside the app: stroke `cv-arrow`, label text `cv-arrow-label`, label chip `cv-arrow-label-bg`, stroke width `size-arrow-stroke`, marker length `size-arrow-head`, label text `t-cv-name` in `font-sans`, chip radius `radius-sm`, and the chip's 4 px padding, 200 px widest width and 1 px halo border. `light` and `dark` differ only in the three colors; `paletteFor(background)` takes `dark` when the drawn background's relative luminance is below 0.5, else `light` (a file or `none` take `light`). `tests/theme/arrowPalette.test.ts` fails if a canvas token changes without the model's copy. No new token.
