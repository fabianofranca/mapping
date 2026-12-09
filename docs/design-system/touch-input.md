# Touch devices: canvas gestures and Palette drag with a finger — [Não lançado] (épico `epic/touch-input`)

## Pendências

- Token `size-resize-hit-coarse` (16px, T5, #4739): the hit size of `.tool-resizer` and `.tool-splitter` under `@media (any-pointer: coarse)` (they override `--size-resize-hit` with it); both dividers also get `touch-action: none`. The design system has no record of it yet.

- The press ring on the canvas (T2, #4736): a circle of `size-touch` across, stroked in `color-accent`, drawn at the finger when a long press is recognized and gone on release or when the rectangle starts. It is drawn by the overlay from `CanvasTokens.pressRing`; the design system has no record of it yet.
- `CatalogWindow`: the Palette drag chip (`.palette-drag-ghost` in `src/theme/catalog.css`, `src/ui/PaletteDragGhost.tsx`) is no longer the browser's drag image kept off the screen: it is a live chip drawn under the pointer (`position: fixed`, `z-index` `--z-popover`, moved with `el.style.transform` on each move, `pointer-events: none`, removed when the drag ends); the Palette type row gets `touch-action: pan-y` and `user-select: none` (`.library-type` in `src/theme/panels.css`). Proved by `tests/app/paletteDrag.test.ts`, `tests/components/LibraryPalette.test.tsx` and `tests/e2e/container.spec.ts`, `tests/e2e/paletteTouch.spec.ts`.

- T6 (#4740): no design system change (the phase adds the test script R113 and the cloud touch helpers; no token, component or style).

## Sincronização

Not written yet: the epic closing fills this in.

## Ficou sem gravar

None yet.
