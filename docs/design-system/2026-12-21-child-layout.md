# Child layout — 2026-12-21 (épico `epic/child-layout`)

## Pendências

- **Details › In the parent** (A1): a section of the Details of a materialized child of a laid-out slot: `Segmented` for Align and Justify (Default, Start, Center, End, Stretch) and a number field for Weight and Span, built from `Section`, `PropertyGrid`, `Segmented` and `TextField`. No new token or component; the screen does not exist in the project's mapping yet.
- **The container edge clip** (D2): the canvas clips the drawing of a laid-out marking at the container's edge (no new token: the clip is geometry), and the selected or hovered outline of a marking past the edge is drawn whole, past it, with the existing selection tokens.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-21: version 179. Both pending items recorded as text only (no token, no preview): A1 in `components/MarkingPanel/README.md` (new paragraph "No pai (A1, #5491)" and the code reference to `src/ui/MarkingChildLayoutSection.tsx`) and D2 in `components/CanvasMarking/README.md` (new paragraph "Corte na borda do container (D2, #5491)" and the code reference to `src/model/componentDrawings.ts`). Contrast: nothing new to check, since both reuse existing controls and selection tokens, which already pass in the light and dark themes. The index got `lastChange`; no DS file was deleted.

## Ficou sem gravar

Nada.
