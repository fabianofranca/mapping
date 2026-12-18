# Arrows and composition — 2026-12-18 (épico `epic/arrows-and-composition`)

## Pendências

- `Arrow`: the stroke of a route around screens (rounded corners in `curve`) and its bend handles (`point` in `straight` and `curve`, `segment` in `elbow`) (#5414).
- `Conceitos.md`: the automatic route goes around the screens (#5414).

## Sincronização

Gravado no artefato **Mapping** on 2026-12-18: version 176 (id `1797554404-ceff`), in one publish with the index last (`lastChange` filled: `Claude`, `Claude Code · epic arrows-and-composition closing`). Checked against `src/canvas/arrowGeometry.ts` (`routePointsBase`, `arrowBendAt`, the shape cache keyed on `arrowObstacleKey`), `src/canvas/input/gestures.ts` and `src/model/arrowAvoid.ts` / `arrows.ts` (`routeRounding`, `AVOID_CLEARANCE` 16). Written, both files in Portuguese like the rest of the artifact:

- `components/Arrow/README.md`: new paragraph "Rota que contorna as telas (#5414)" (automatic route goes around the page's containers with 16 units of clearance; `elbow` draws the path, `straight` draws it taut, `curve` rounds its orthogonal corners with a 16-unit radius; each drawn bend is a through-point handle in `straight` and `curve`, each middle stretch the segment handle in `elbow`; a drag stores the route as seen, with the automatic sides stored alongside the points; a double click on a bend over a tip removes the bend).
- `Conceitos.md`: the Seta concept says the automatic route goes around the screens, and its code line adds `arrowAvoid.ts`.
- `project/design-system.json`: `lastChange` only.

Contrast: nothing to recalculate. No token, color, size, icon or preview was added or changed; the route uses the existing `cv-arrow`, `cv-arrow-select`, `cv-halo` and `size-handle`, whose light and dark ratios are those already in `Contraste.md`.

## Ficou sem gravar

None.
