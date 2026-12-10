# Touch devices: canvas gestures and Palette drag with a finger — [2026-12-10] (épico `epic/touch-input`)

## Pendências

- Token `size-resize-hit-coarse` (16px, T5, #4739): the hit size of `.tool-resizer` and `.tool-splitter` under `@media (any-pointer: coarse)` (they override `--size-resize-hit` with it); both dividers also get `touch-action: none`. The design system has no record of it yet.

- The press ring on the canvas (T2, #4736): a circle of `size-touch` across, stroked in `color-accent`, drawn at the finger when a long press is recognized and gone on release or when the rectangle starts. It is drawn by the overlay from `CanvasTokens.pressRing`; the design system has no record of it yet.
- `CatalogWindow`: the Palette drag chip (`.palette-drag-ghost` in `src/theme/catalog.css`, `src/ui/PaletteDragGhost.tsx`) is no longer the browser's drag image kept off the screen: it is a live chip drawn under the pointer (`position: fixed`, `z-index` `--z-popover`, moved with `el.style.transform` on each move, `pointer-events: none`, removed when the drag ends); the Palette type row gets `touch-action: pan-y` and `user-select: none` (`.library-type` in `src/theme/panels.css`). Proved by `tests/app/paletteDrag.test.ts`, `tests/components/LibraryPalette.test.tsx` and `tests/e2e/container.spec.ts`, `tests/e2e/paletteTouch.spec.ts`.

- T6 (#4740): no design system change (the phase adds the test script R113 and the cloud touch helpers; no token, component or style).

## Sincronização

Gravado no artefato **Mapping** em 2026-12-10: versão 164. Written in one call, with the index last (`lastChange` set):

- `project/tokens.json`: new `size-resize-hit-coarse` (16px) in the `size` family, with its usage note (coarse-pointer dividers, `touch-action: none`).
- `project/Layouts.md` (Janelas): the divider hit area under `@media (any-pointer: coarse)` and `touch-action: none` on `.tool-resizer` and `.tool-splitter`.
- `project/Canvas.md`: new paragraph "Anel do toque longo" (press ring of `size-touch` across, stroked in `color-accent`, from `CanvasTokens.pressRing`).
- `project/components/CatalogWindow/README.md`: the Palette drag chip is now a live chip under the pointer (`position: fixed`, `z-popover`, `pointer-events: none`), and the Palette row gets `touch-action: pan-y` and `user-select: none`.
- `project/design-system.json`: `lastChange`.

T6 (#4740) had no design system change, so nothing was written for it. The ring contrast figures were taken from the existing `color-accent` usage notes, not recalculated.

## Ficou sem gravar

None.
