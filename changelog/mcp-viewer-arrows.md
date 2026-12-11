# Arrows in the MCP drawings and the viewer — [Não lançado] (épico `epic/mcp-viewer-arrows`, PR #5029, MCP 0.123.0, schema v30 unchanged)

## Adicionado

- The shared arrow drawing in the model (MV1, #4853): `src/model/arrowPath.ts` holds the stroke geometry moved from the canvas (`curvePath`, `pathMidpoint`, `headDirection`, `startDirection`, `trimPathEnd`, `headPoints`, `markerPoints`, `isHollowMarker`, `pathBehindMarkers`); `routeBetween` (the body of `arrowRoute`, with no project) and `arrowsOfSpace` (a container's arrows in its pixels, with look and name); `lookOfType` (the look of an annotation type with no project); `ARROW_PALETTE` and `paletteFor` (the canvas arrow tokens as values, checked against the tokens by a test); and `arrowScene` (the arrows as scene nodes at a scale). The canvas draws as before and imports the moved helpers; nothing is drawn outside the canvas yet.
- The MCP draws the arrows (MV2, #4854): `render_container` and `render_marking` take `arrows` (default `true`) and draw each arrow whose two ends are in the drawn space, after the components, with the canvas's route, markers, line, color and label chip (palette by the drawn background); the response carries `arrows`, how many were drawn. `get_marking_image` of an arrow with both ends in one container returns the crop of the arrow and its ends (or the container with the box outlined), and the crop of a marking in a container without a file shows the arrows. The `compare` and the previews draw the arrows too. MCP minor `0.123.0` (provisional).

## Alterado

- `get_marking_image` keeps the `arrow` error only for an arrow between containers or on the canvas, with a hint to `render_container`; `render_marking` on an arrow keeps it, with a hint to `get_marking_image`.
