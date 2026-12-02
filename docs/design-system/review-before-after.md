# Review: Both / Before / After — [Não lançado] (épico `epic/review-before-after`)

## Pendências

- **RV1:** the review canvas toggle **Both / Before / After** (`Segmented` with three segments, `ReviewViewToggle`), in place of Current / Proposed.
- **RV2:** the canvas tokens `cv-review-in` (green, what comes) and `cv-review-out` (red, what leaves), theme-independent like `cv-invalid`, each at least 3:1 over `cv-halo`; the review canvas marks per view, where what comes is a solid `cv-review-in` outline (the created one with a tint at `opacity-dimmed`) and what leaves is a dashed `cv-review-out` outline (the removed one faded at `opacity-ancestor` in Both, with no hatch; the old rectangle of a moved one dashed out, replacing the dotted ghost); the badge corners (the `−` of a removed marking or container at the bottom-end corner, every other badge at the top-end one); and the legend rows (created, moved, removed) with their outline swatches.
- **RV3:** the review labels never collide (`reviewLabels`, pure, screen px). A created marking's name is drawn outside its top-start edge and a removed one's struck name (Both) at the first free of top-start, bottom-start, top-end (right-aligned) and bottom-end; Before keeps the struck name in its normal place. The obstacles are the markings' name headers, the created names, the review labels already placed and the review badges. With the four places taken the search goes on: each place stepped outward one label height at a time (up to four steps), then above the container's top edge and below its bottom edge, and only as the **last resort** the label with the widest free run is cut to that run and ends in an ellipsis (`…`); the full name stays in Details and in the Tree. A label never overlaps an obstacle, even when it goes above everything.
- **RV4:** the **struck removed row of the Tree** (`tree-row-removed`, review Both view only): the row's name is struck (`text-decoration: line-through`) in `--color-danger` with the `minus` icon before it, so color is never the only cue; the selected row keeps the accent text. The row has no lock, no menu and no layer dots, and its accessible name is "<name>, removed by the proposal" (`review.tree.removed`). Where it sits: under its parent when the parent is in the Tree, otherwise at the end of the roots of its container (or of the canvas); a removed container is the last of the containers.

## Sincronização

Nothing written yet to the **Mapping** artifact: the pending items above wait for the epic closing.

## Ficou sem gravar

The pending items above.
