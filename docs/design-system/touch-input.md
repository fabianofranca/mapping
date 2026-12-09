# Touch devices: canvas gestures and Palette drag with a finger — [Não lançado] (épico `epic/touch-input`)

## Pendências

- `CatalogWindow`: the Palette drag chip (`.palette-drag-ghost` in `src/theme/catalog.css`, `src/ui/PaletteDragGhost.tsx`) is no longer the browser's drag image kept off the screen: it is a live chip drawn under the pointer (`position: fixed`, `z-index` `--z-popover`, moved with `el.style.transform` on each move, `pointer-events: none`, removed when the drag ends); the Palette type row gets `touch-action: pan-y` and `user-select: none` (`.library-type` in `src/theme/panels.css`). Proved by `tests/app/paletteDrag.test.ts`, `tests/components/LibraryPalette.test.tsx` and `tests/e2e/container.spec.ts`, `tests/e2e/paletteTouch.spec.ts`.

## Sincronização

Not written yet: the epic closing fills this in.

## Ficou sem gravar

None yet.
