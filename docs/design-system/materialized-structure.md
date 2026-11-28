# Stored structure for materialized markings — [Não lançado] (épico `epic/materialized-structure`)

## Pendências

- **Canvas — the structural drop (MS4, #3140):** a new canvas state while a single materialized marking is dragged. The target slot lights up with the same dashed rectangle as the file drop target (`dropRect`, token `cv-select`), and an **insertion line** (solid, `cv-select`, the stroke width of the drop rectangle) shows where the marking would be inserted among the slot's children, along the slot's main axis (x in a `row`, y in a `column`, the reading order in a `grid`, mirrored by `reverse` and `rtl`; none in a `none` slot). Dragging into an observation marking lights it up like the container snap. No new token, component or icon.
- **Palette — the drop on a slot (MS4):** the slot under the pointer lights up (its box, not the whole marking) and is stored with the parent.

## Sincronização

Nothing is written to the **Mapping** artifact in a phase: the epic closing writes the pending items above.

## Ficou sem gravar

None.
