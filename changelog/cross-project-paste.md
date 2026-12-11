# Paste copied markings and containers into another project — [Não lançado] (épico `epic/cross-project-paste`, PR #5062, MCP 0.124.1 (provisional patch, no change in behavior), schema v30 unchanged)

- Stage in progress (#3869): Ctrl+V and the menus' Paste work in another project, in the same tab and in other tabs. The entries of each phase are added as the phases land.

## Adicionado

- Paste into another project (model, XP1, #4863): `copySnapshot` records the specializations and icon packs the copy uses; `crossProjectNeeds` says what the target lacks (a specialization, a type or spec layer of its version, an icon pack, a type style); `pasteItems(..., { foreign: true })` refuses what is missing with its code and pastes with the layers, styles and references mapped to the target's, in one project change. Nothing changes yet in the app: the store, the session and the screens follow in the next phases.
- Paste into another project (store and session, XP2, #4864): the session pastes from another project's files. `session.pasteItems` takes a read-only `CopySource`; it checks what the target lacks before reading or writing any file (a refusal changes nothing and names the need), copies each original image into the target's `images/` under a new name, and pastes in one undo entry. `actions.pasteNeeds` and `actions.pasteItems(..., foreign)` are the store side. Nothing changes yet on the screens.
- MCP `0.124.1`, a provisional patch with no change in behavior: no tool, parameter or format changes (the epic's closing settles the final number).
