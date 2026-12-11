# Paste copied markings and containers into another project — [Não lançado] (épico `epic/cross-project-paste`, PR #5062, MCP 0.124.1 (provisional patch, no change in behavior), schema v30 unchanged)

- Stage in progress (#3869): Ctrl+V and the menus' Paste work in another project, in the same tab and in other tabs. The entries of each phase are added as the phases land.

## Adicionado

- Paste into another project (model, XP1, #4863): `copySnapshot` records the specializations and icon packs the copy uses; `crossProjectNeeds` says what the target lacks (a specialization, a type or spec layer of its version, an icon pack, a type style); `pasteItems(..., { foreign: true })` refuses what is missing with its code and pastes with the layers, styles and references mapped to the target's, in one project change. Nothing changes yet in the app: the store, the session and the screens follow in the next phases.
- Paste into another project (store and session, XP2, #4864): the session pastes from another project's files. `session.pasteItems` takes a read-only `CopySource`; it checks what the target lacks before reading or writing any file (a refusal changes nothing and names the need), copies each original image into the target's `images/` under a new name, and pastes in one undo entry. `actions.pasteNeeds` and `actions.pasteItems(..., foreign)` are the store side. Nothing changes yet on the screens.
- Paste into another project in the same tab (XP3, #4865): copy in one project, open another and Ctrl+V or the menu's Paste pastes there, with each container's image file copied into the target's `images/`, in one undo entry. A copy that uses something the target lacks is refused with a toast that names it (`Apply {spec} in this project first.`, `{spec} in this project has no {item}, which the copy uses.`, `Add the icon pack {pack} to this project first.`, `Create the style {style} of {type} in this project first.`), and nothing is written. A copy of the same project made in another folder or zip counts as another project. The same-project paste works as before.
- MCP `0.124.1`, a provisional patch with no change in behavior: no tool, parameter or format changes (the epic's closing settles the final number).

## Alterado

- The menus' Paste is enabled in another project (XP3, #4865): it is disabled only with "Copy something first.", and Ctrl+V no longer shows "Paste it in the project it was copied from." (the text is removed from both languages).
