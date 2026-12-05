# App stalls on large projects: Marking tree renders every row, save serializes whole project — 2026-12-05 (épico `epic/large-project-speed`, PR #4102, MCP 0.102.3, schema v29 unchanged)

Stage #4083.

## Adicionado

- `npm run perf:app` measures the large project in the real app (a 14 MB `mapping.json` with 12,100 markings and 2,000 arrows; open, page switch, rename and autosave, review, apply) in Chromium and prints the longest task and the blocked time of each action; the record and the targets are in `docs/ARCHITECTURE.md#performance`.
- Script R92 in `docs/TESTING.md` (large project: windowed tree, page switch, rename, review and apply), in block 4 of the tester's round.

## Alterado

- The save of a large project is faster: `serialize` reuses the text of the markings, containers, arrows and annotations that did not change (and `serializeSpec` the text of an unchanged library), so a save after a small edit costs a fraction of a full serialization. The bytes of `mapping.json` on disk do not change. Budget in `npm run test:perf`: the re-serialization after one rename stays under 25% of a cold one.
- **Tree on large pages:** the Marking tree draws only the rows near the viewport (a window of rows between two spacers) instead of every row, so opening or editing a page with thousands of markings no longer renders them all; keyboard focus, Locate and scrolling to the selection keep working on rows outside the window.
- **Canvas bar's panel:** the filter popover no longer reads computed styles while it is closed, so each render of the bar stops forcing a layout.
- The `dist/index.html` ceiling went up 16 KiB, from 3,211,264 to 3,227,648 bytes, by the budget rule; above the limits, `bug` #4154 for the owner to review
- The `dist/index.html` ceiling went up another 16 KiB at the closing, from 3,244,032 to 3,260,416 bytes, by the budget rule (the sync kept `main`'s higher ceiling, so the epic's first raise was made again over it); above the limits, `bug` #4268 for the owner to review
- MCP 0.102.3 (patch): `src/model/serialization.ts` enters the bundle, with no change in behavior.
- Fixes of the closing review: the save's block cache keeps the blocks of the last version only (an undo history no longer holds a copy of the array text per version); the Tree no longer redraws a focused row that was removed and came back with its ancestor; the re-serialization budget runs in the `perf-model` project, with the memory check.
- Test script text fixes from the round (docs only): R85.3 expects the accepted count to rise by the row plus its dependencies; R92.10's second `jq` tolerates a marking without a name; R30.13 expects `schemaVersion` 29; R30.12 falls back to empty canvas above the box; R92.9 reads the 2,880 rows on a page not collapsed in R92.6; R0.4b says to choose **Edit** before the Delete.
- Test script text fix from the retest (docs only): R6.12 expects the second import to take `nome-r6-2.<ext>` (the deleted container keeps `nome-r6.<ext>` reserved while it is in the undo history) and `nome-r6.<ext>` back after the two undos, consistent with R6.13.
