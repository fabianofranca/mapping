# Component format: clipPath, polyline and $join — [Não lançado] (épico `epic/clip-path-chart`, PR #3595, MCP 0.90.0, schema v29)

MCP minor, viewer minor, project schema unchanged, component `formatVersion` 4 unchanged. Stage #3436.

## Adicionado

- Component format: a `frame` accepts `clipPath: { d, viewBox, fillRule?, mirror? }`, which clips its children to an arbitrary vector shape, like the `clip` of an icon (`formatVersion` 4, no bump). `d` is SVG path data in `viewBox` units (or a text expression, like `path.d`), scaled on each axis to the frame's box. The frame's own fill, stroke and shadow stay whole, and with `clip: true` the box still clips too. The app's canvas, the Catalog and the viewer draw it; the layout and the measurement do not change. An earlier app or MCP refuses it with `unknown key: clipPath`; a child marking in a slot is not cut by the path.
- `docs/COMPONENT-FORMAT.md` ("Clip path on a frame: `clipPath`"), `docs/component.schema.json` and the `spec-author` skill describe the key and how to bring a design tool's mask over a group.
