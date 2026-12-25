# Mirror containers — [Não lançado] (épico `epic/mirror-containers`)

## Pendências

- **Canvas title of a mirror** (MI3): a mirror without a name is titled "Mirror of <original>" / "Espelho de <original>" (key `canvas.mirrorTitle`) on the existing image title; same tokens, no new component.
- **`mirror` icon** (decision 13): on the canvas, a named mirror shows the `mirror` icon before its name, as tall as the title's line (`type.image.line`), in the name's color with the same surface halo; an unnamed one reads "Mirror of <original>" with no icon. The faded layer of what leaves and the read-only previews draw the same title and the original's image or background; image export and the `render_*` tools draw no container title, as before.
- **`mirror` icon** (decision 13, MI6): new shape in `src/ui/icons.tsx` (axis and two facing triangles), used before the name in the Marking tree's container row.
- **Details "Mirror" section** (MI6): a collapsible `Section` with "Mirror of: <original>" and the "Go to the original" button, or the "Mirrors" list on the original; it reuses the variants section's classes (`.variants-section`, `.variants-list`, `.variants-row`), no new tokens.
- **"Follows the original" in settings fields** (MI6): density, direction, drawing mode axes and chosen container classes of a mirror are a disabled `Select` with that single option.
