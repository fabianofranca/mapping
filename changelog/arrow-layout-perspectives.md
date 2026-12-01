# Arrow layout per perspective — [Não lançado] (épico `epic/arrow-layout-perspectives`, PR #3444, MCP 0.86.0, schema v28)

## Adicionado

- Each perspective can keep its own arrow layout (schema v28): the anchor sides, the route and the style of an arrow, stored in `perspectives[].arrows` and drawn only in that perspective. The first edit copies what the perspective shows; Full and the other perspectives are untouched. Older files migrate with only the number bumped, and the "Only me" perspectives already stored in the browser still load.
- The file checks (`perspective-arrow-missing`, `perspective-arrow-duplicate`) and the repair drop an entry of an arrow that no longer exists and keep the first of a repeated one.
- An entry follows the arrow's life: deleting the arrow (or its marking, container or page) removes it from every perspective, and an end that changes space clears its route and keeps the sides and style.
