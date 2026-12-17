# Agent build loop through the MCP — 2026-12-16 (épico `epic/agent-build-loop`)

## Pendências

- **"From the library" line (D3, #5332).** The review's Design group and the container's Design section gain a collapsed line `Da biblioteca (N)` / `From the library (N)` (a `Button` `sm` link with a chevron, reusing the `review-design-*` classes) that opens one block per library type with its finding rows; no new token. Pending: the design pass of its spacing and of the nested list.

## Sincronização

Gravado no artefato **Mapping** em 2026-12-16: version 175 (`1797475622-cac3`). The single pending item was recorded as an update of the nearest existing entries, README only (no preview, in pt-BR like the rest of the artifact): `ReviewDesign` gained the "Da biblioteca (N)" line (a `Button` `sm` link with a chevron, collapsed by default, one block per library type with its finding rows, read-only, reusing the `review-design-*` classes, code in `src/ui/DesignLibraryEntries.tsx`, texts `design.library.*`), and `ContainerDesignSection` points to it for the container's Design section. No token, icon or visual was added, so no contrast check applied.

## Ficou sem gravar

- **Design pass of the "From the library" line's spacing and nested list**, and a live preview of its closed and open states. Motivo: the item only asked for the collapsed line and its reuse of existing classes; the spacing between the type blocks and the nested finding list is an open design decision of the owner (the pending item itself says so), and the existing `ReviewDesign` and `ContainerDesignSection` previews were not touched to avoid approximating a state that is not final.
