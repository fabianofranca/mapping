# Palette drag shows a component chip, not a Palette block — 2026-12-05 (épico `epic/palette-drag-image`)

## Pendências

- `CatalogWindow`: the Palette's drag chip (`.palette-drag-ghost` in `src/theme/catalog.css`, built by `src/ui/PaletteDragGhost.tsx`); proved by `tests/components/LibraryPalette.test.tsx` and `tests/e2e/container.spec.ts`.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-05: version 140 (`1796435065-51c7`, before it `1796381881-8237`). The `CatalogWindow` guide (`project/components/CatalogWindow/README.md`) got a note on the Palette drag image (what the chip shows, the tokens it uses, centered under the cursor, `aria-hidden`, off-screen and removed after `dragstart`, contrast from the `tokens.json` ratios) and its code-references line cites `PaletteDragGhost.tsx`, `.palette-drag-ghost` and the two tests; the `CatalogWindow` preview (`preview.html`) got a section on the drag image with three chips (plain type, container type with the icon, long name), card height 1180 → 1340; the index only changed `lastChange`. No token, icon or other component file changed.

## Ficou sem gravar

- `.palette-drag-ghost` is not in the DS `bundle.css` (the preview carries its own `<style>`, as other previews do for classes missing from the bundle). Motivo: the `bundle.css` is generated from the app's CSS and rewriting it is out of the delivery's scope; the item "Classes missing from `bundle.css`" of `docs/DESIGN-SYSTEM.md` can take it.
- The new preview section was not rendered in a browser, so its card height (1340) is an estimate and its contrast rests on the ratios already in `tokens.json`. Motivo: no browser could open the artifact from the closing session; it matches the existing "Card height" and "Contrast" items under "To check" in `docs/DESIGN-SYSTEM.md`.
