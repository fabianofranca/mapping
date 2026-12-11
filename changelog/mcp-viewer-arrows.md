# Arrows in the MCP drawings and the viewer — [Não lançado] (épico `epic/mcp-viewer-arrows`, PR #5029, MCP 0.123.0, schema v30 unchanged)

## Adicionado

- The shared arrow drawing in the model (MV1, #4853): `src/model/arrowPath.ts` holds the stroke geometry moved from the canvas (`curvePath`, `pathMidpoint`, `headDirection`, `startDirection`, `trimPathEnd`, `headPoints`, `markerPoints`, `isHollowMarker`, `pathBehindMarkers`); `routeBetween` (the body of `arrowRoute`, with no project) and `arrowsOfSpace` (a container's arrows in its pixels, with look and name); `lookOfType` (the look of an annotation type with no project); `ARROW_PALETTE` and `paletteFor` (the canvas arrow tokens as values, checked against the tokens by a test); and `arrowScene` (the arrows as scene nodes at a scale). The canvas draws as before and imports the moved helpers; nothing is drawn outside the canvas yet.

## Alterado
