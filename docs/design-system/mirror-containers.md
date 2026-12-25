# Mirror containers — [Não lançado] (épico `epic/mirror-containers`)

## Pendências

- **Canvas title of a mirror** (MI3): a mirror without a name is titled "Mirror of <original>" / "Espelho de <original>" (key `canvas.mirrorTitle`) on the existing image title; same tokens, no new component.
- **`mirror` icon** (decision 13): a named mirror shows just its name on the canvas.
- **`mirror` icon** (decision 13, MI6): new shape in `src/ui/icons.tsx` (axis and two facing triangles), used before the name in the Marking tree's container row.
- **Details "Mirror" section** (MI6): a collapsible `Section` with "Mirror of: <original>" and the "Go to the original" button, or the "Mirrors" list on the original; it reuses the variants section's classes (`.variants-section`, `.variants-list`, `.variants-row`), no new tokens.
- **"Follows the original" in settings fields** (MI6): density, direction, drawing mode axes and chosen container classes of a mirror are a disabled `Select` with that single option.
