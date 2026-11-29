# Stored structure for materialized markings — 2026-11-29 (épico `epic/materialized-structure`)

## Pendências

- **Canvas — the structural drop (MS4, #3140):** a new canvas state while a single materialized marking is dragged. The target slot lights up with the same dashed rectangle as the file drop target (`dropRect`, token `cv-select`), and an **insertion line** (solid, `cv-select`, the stroke width of the drop rectangle) shows where the marking would be inserted among the slot's children, along the slot's main axis (x in a `row`, y in a `column`, the reading order in a `grid`, mirrored by `reverse` and `rtl`; none in a `none` slot). Dragging into an observation marking lights it up like the container snap. No new token, component or icon.
- **Palette — the drop on a slot (MS4):** the slot under the pointer lights up (its box, not the whole marking) and is stored with the parent.

## Sincronização

Gravado no artefato **Mapping** on 2026-11-29: versions 120 and 121. Both pending items were written. Canvas (MS4): `Canvas.md` gained the structural-drop (slot) row in the table of drawn states and a structural-drop paragraph (slot lit with the `dropRect` dashed rectangle in `cv-select`, solid insertion line in `cv-select` with the same stroke width, axis by `row`/`column`/`grid`/`reverse`/`rtl`, no line in a `none` slot, observation marking lit like the container snap, code in `src/canvas/structuralDrop.ts` and `src/canvas/renderers/overlay.ts`). Palette (MS4): the `CatalogWindow` guide gained a drop-on-a-slot paragraph (the slot box under the pointer lights up and is stored with the parent; the insertion line points back to the Canvas section). No token, component or icon was added and only existing tokens are used (`cv-select`), so the contrast pairs are the ones already in the DS for both themes; no preview changed (the drop state is a canvas overlay, and `Canvas.md` has no preview). Version 120 carried the two guides and version 121 the index with `lastChange` filled. The guide text was written in Portuguese, like the rest of the artifact.

## Ficou sem gravar

Nothing: every pending item was recorded.
