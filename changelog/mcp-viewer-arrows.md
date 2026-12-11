# Arrows in the MCP drawings and the viewer — [Não lançado] (épico `epic/mcp-viewer-arrows`, PR #5029, MCP 0.123.0, schema v30 unchanged)

## Adicionado

- The shared arrow drawing in the model (MV1, #4853): `src/model/arrowPath.ts` holds the stroke geometry moved from the canvas (`curvePath`, `pathMidpoint`, `headDirection`, `startDirection`, `trimPathEnd`, `headPoints`, `markerPoints`, `isHollowMarker`, `pathBehindMarkers`); `routeBetween` (the body of `arrowRoute`, with no project) and `arrowsOfSpace` (a container's arrows in its pixels, with look and name); `lookOfType` (the look of an annotation type with no project); `ARROW_PALETTE` and `paletteFor` (the canvas arrow tokens as values, checked against the tokens by a test); and `arrowScene` (the arrows as scene nodes at a scale). The canvas draws as before and imports the moved helpers; nothing is drawn outside the canvas yet.
- The viewer's `arrows` input (MV3, #4855): `ViewerOptions.arrows` and `update({ arrows })` (and the React wrapper's `arrows` prop) draw `{ from, to, name?, style?, typeId?, values? }` arrows between instance ids in a layer between the drawings and the highlights, with the canvas's route (`curve` by default) and the look the library type declares (`lookOfType`, the case `values` picks, the color in the drawing mode), the palette by the screen background, and a label chip from `name`. Image only (`instanceAt`, `onHover` and `onClick` ignore them; `toDataURL()` includes them); an arrow with an unknown end is skipped. `ViewerArrow` is exported; viewer version 0.17.0.

## Alterado
