# Arrows in the MCP drawings and the viewer — 2026-12-11 (épico `epic/mcp-viewer-arrows`)

## Pendências

None for the artifact: the epic adds no component, token or icon to the app. The viewer's new `arrows` input draws an arrow with the look the library type declares, and the MCP draws arrows in render images with `ARROW_PALETTE`; both reuse the canvas arrow tokens already in the **Mapping** artifact, and the viewer and the MCP are outside the app's design system. The phase item below records the mirror of those tokens for drawings outside the app.

- `ARROW_PALETTE` (MV1, `src/model/arrowPalette.ts`) mirrors the canvas arrow tokens for drawings outside the app: stroke `cv-arrow`, label text `cv-arrow-label`, label chip `cv-arrow-label-bg`, stroke width `size-arrow-stroke`, marker length `size-arrow-head`, label text `t-cv-name` in `font-sans`, chip radius `radius-sm`, and the chip's 4 px padding, 200 px widest width and 1 px halo border. `light` and `dark` differ only in the three colors; `paletteFor(background)` takes `dark` when the drawn background's relative luminance is below 0.5, else `light` (a file or `none` take `light`). `tests/theme/arrowPalette.test.ts` fails if a canvas token changes without the model's copy. No new token.

## Sincronização

Sem impacto: no component, token or icon of the app was added or changed (no change under `src/ui/`, `src/theme/` or `src/ui/icons.tsx`), so nothing was written to the **Mapping** artifact.

## Ficou sem gravar

None.
