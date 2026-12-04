# Materialized defects: stored child keeps its parent on a nudge, loose plugin overlay, text tolerance for size notices — 2026-12-03 (épico `epic/materialized-defects`, PR #3830, MCP 0.96.0, schema v29 unchanged)

## Alterado

- The text width tolerance of the size notices is documented in `docs/AGENT-GUIDE.md` and `docs/MCP.md`; `docs/PLUGIN-FORMAT.md` and the `spec-author` skill describe the plugin's loose overlay (`update_marking` `parent: null`) (MD2 #3774, MD3 #3775)
- New e2e check of the text tolerance in CI and the tester scripts R57.15, R32.19 and R58.16 (MD1 #3773, MD2 #3774, MD3 #3775); the MD3 round script text and `import_format` notes fixed in CL1 (#3899)

## Corrigido

- Dragging a stored child a few pixels by the part outside its slot, or while its parent's layer is hidden, keeps its parent and slot; it becomes loose only when dropped completely off its parent (MD1 #3773)
- A format plugin can leave a node loose (`update_marking` `parent: null`); the SDUI FAB keeps its `bottom-end` anchor on a screen whose content reaches it (#3289, MD2 #3774)
- `Size differs from its materialization` and `The component does not fit` tolerate the small text width differences between measurers (up to 5% on a size that follows the text), so a project laid out by the MCP no longer shows false notices on another machine (MD3 #3775) (#3310, MD3 #3775)
- `import_format` no longer reports, as batch `warnings`, the width and height of a plugin result's `rect` that a materialized marking ignores (the result gives only the position; the user never wrote that size) (MD3 round, CL1 #3894)

## Adicionado

- `parent` and `slot` in a format plugin's `update_marking`, with the MCP's own rules (`docs/PLUGIN-FORMAT.md#the-result-of-parse`); `create_marking` still refuses `parent`. Plugin contract stays 1: an older MCP or app refuses a result that uses them with `plugin-output-invalid` (MD2 #3774)
