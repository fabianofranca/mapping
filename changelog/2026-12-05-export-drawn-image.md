# Export the drawn image of components and containers — 2026-12-05 (épico `epic/export-drawn-image`, PR #4101, MCP 0.102.1, schema v29 unchanged)

Stage #4056.

## Adicionado

- Test script R91 (`docs/TESTING.md`): export of the drawn image of containers, components and canvas components, run alone in the cloud with its own visual pass; R46.5 now checks that a note in a container without a file exports.

## Alterado

- A new container (image paste or add) is placed off the page's canvas markings, so a canvas note under the view center is no longer taken into it by containment (`placementNear` and `placementBeside`).
- "Export image…" draws components (also over the container's file) and exports containers and canvas components, with no mapping overlays; a region over a file with no component keeps the same crop.
- MCP patch 0.102.1: `src/model/imageExport.ts` (the export targets of the model) enters the bundle, and `add_container` with `center` or `beside` now places the new container off the page's canvas markings (as the app does), so a canvas note is no longer taken into it by containment; a container added with no `center` or `beside` keeps the old placement.
