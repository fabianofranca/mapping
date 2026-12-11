# Paste copied markings and containers into another project — [Não lançado] (épico `epic/cross-project-paste`, PR #5062, MCP 0.124.1 (provisional patch, no change in behavior), schema v30 unchanged)

- Stage in progress (#3869): Ctrl+V and the menus' Paste work in another project, in the same tab and in other tabs. The entries of each phase are added as the phases land.

## Adicionado

- Paste into another project (model, XP1, #4863): `copySnapshot` records the specializations and icon packs the copy uses; `crossProjectNeeds` says what the target lacks (a specialization, a type or spec layer of its version, an icon pack, a type style); `pasteItems(..., { foreign: true })` refuses what is missing with its code and pastes with the layers, styles and references mapped to the target's, in one project change. Nothing changes yet in the app: the store, the session and the screens follow in the next phases.
- Paste into another project (store and session, XP2, #4864): the session pastes from another project's files. `session.pasteItems` takes a read-only `CopySource`; it checks what the target lacks before reading or writing any file (a refusal changes nothing and names the need), copies each original image into the target's `images/` under a new name, and pastes in one undo entry. `actions.pasteNeeds` and `actions.pasteItems(..., foreign)` are the store side. Nothing changes yet on the screens.
- Paste into another project in the same tab (XP3, #4865): copy in one project, open another and Ctrl+V or the menu's Paste pastes there, with each container's image file copied into the target's `images/`, in one undo entry. A copy that uses something the target lacks is refused with a toast that names it (`Apply {spec} in this project first.`, `{spec} in this project has no {item}, which the copy uses.`, `Add the icon pack {pack} to this project first.`, `Create the style {style} of {type} in this project first.`), and nothing is written. A copy of the same project made in another folder or zip counts as another project. The same-project paste works as before.
- Paste in another tab and after a reload (XP4, #4866): Ctrl+C also saves the copy in the browser (IndexedDB, one record, overwritten at each copy), so Ctrl+V and the menus' Paste in another tab or window of the app, or after reloading the page, paste the newest copy with its images read again from the source project (a local project, or a remembered folder after Chrome's folder prompt). A source that cannot be opened from that tab (a removed project, a folder outside the recents or in the origin's private storage, a refused permission) is refused with "The project the copy came from cannot be read. Open it, copy again and paste.", and nothing changes. Without IndexedDB, the same-tab paste works as before.
- Script R124 (XP5, #4867): `docs/TESTING.md` gets the script "Paste into another project" (13 steps: a marking, a container with a new image file and a Material 3 list item from one project to another, in the same tab, in a second tab and after a reload; the refusals into a new project and for a style or an icon pack the target lacks; one undo; the source untouched; a visual pass), in block 7 of the full round of `docs/TESTING-NUVEM.md`; R89.15 now points to it.
- MCP `0.124.1`, a provisional patch with no change in behavior: no tool, parameter or format changes (the epic's closing settles the final number).

## Alterado

- The menus' Paste is enabled in another project (XP3, #4865): it is disabled only with "Copy something first.", and Ctrl+V no longer shows "Paste it in the project it was copied from." (the text is removed from both languages).
- The copy survives a reload and reaches the app's other tabs (XP4, #4866): it was kept only by the tab until now.

## Corrigido

- Script R124 (CL1, #5156): R124.3 copies the **Login** container (it has an image file; **Settings** has none), R124.10 checks the **Notes** layer through Details › **Add annotation** (the app has no Layers window), and R124.1 says `h0.txt` is compared at R124.11, before it changes `a` on purpose.
