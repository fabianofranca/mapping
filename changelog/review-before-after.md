# Review: Both / Before / After — [Não lançado] (épico `epic/review-before-after`, PR #3507, MCP 0.87.1 provisional, schema v26 unchanged)

MCP patch, schema v26 unchanged.

## Alterado

- **The review canvas has three views, Both / Before / After (stage #3206, RV1):** the toggle on the canvas controls is now a three-segment **Both / Before / After** (pt-BR **Ambos / Antes / Depois**) in place of Current / Proposed. The review opens on **Both**; **Before** shows the project as it is and **Both** and **After** show it "as it would be" (this phase changes no look: Both draws what Proposed drew). **P** toggles Before ↔ After (from Both it goes to Before). The chosen view is resumed; a resume saved by an older version (`current` / `proposed`) reopens on Before / Both. In Details, an item that exists only on the other side says **Not in Before** (with **See After**) or **Not in After** (with **See Before**); in Both a removed item has no such notice. The canvas host publishes `data-review-view`. The interactive guide says "compare Before × After".
