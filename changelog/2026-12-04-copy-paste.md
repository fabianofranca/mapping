# Copy, paste and duplicate — 2026-12-04 (épico `epic/copy-paste`, PR #3884, MCP 0.99.1, schema v29 unchanged)

## Adicionado

- The model's paste on a marking now enters it when it can hold the copy (the screens that wire it come with the next phases): into the slot of a component that accepts it (after the slot's last child) or inside a marking that contains others, at a free spot; any other marking still gets the copy beside it.
- Records opened with the epic; each phase adds its own item.
- The model's paste now copies containers, canvas frames with their screens and multi-selections (the screens that wire it come with the next phases): a container copy gets a new image file name and keeps its name, size, scale, color, lock, background, drawing mode, density, direction and classes, without its source or variant group; the block lands on the canvas of the open page keeping its relative positions, never over a screen, and in a mixed copy the markings that lived in a screen land in the screen under them. The duplicate of a selection copies each group beside itself in its own space, containers and notes included.
- MCP server 0.99.1: no change in behavior; the model's copy and paste rules (`copySnapshot`, `pasteItems` and `pastePlacement`, `duplicateMarking` placed beside the original) enter the bundle.
- The store and the session now paste and duplicate (the keyboard and the menus that call them come with the next phases): the paste and the duplicate are one undo entry each, go through the same creation rules as any new item (with a perspective open, a new canvas marking that is not floating is refused, and a note or a container enters it), lay out the pasted materialized markings, and a pasted or duplicated container gets its own image file, copied before the project is saved; any failure pastes nothing and leaves no file behind.
- Ctrl+V pastes what Ctrl+C copied: beside the selected marking, inside the selected container or on the canvas of the open page, at the view center, in one undo entry; the pasted items become the selection and a repeated Ctrl+V pastes beside the previous paste. Ctrl+D duplicates the selection beside itself without touching the clipboard. In View both show a notice (`Choose Edit to paste.`, `Choose Edit to duplicate.`) and in a read-only project or a review they do nothing; a paste that cannot happen says why (it does not fit, the specialization is no longer applied, an image file could not be read, the Main perspective is needed) and pastes nothing. The Help lists the three keys.
- The item menus (canvas menu, Tree right-click menu and the Tree row's ⋯) of a marking or a container get **Copy**, **Paste** and **Duplicate** before **Copy reference**, with or without a folder, and the canvas menu of an empty place gets **Paste**, which pastes at the click point. Copy and Duplicate act on the selection when the item is in it, otherwise on the item alone; Paste is disabled with its reason as the tooltip (`Copy something first.` or `Paste it in the project it was copied from.`) and never reads the system clipboard, so it opens no permission prompt. In View Paste and Duplicate are hidden; in a read-only project and in a review they are disabled.
- Script R89 (Copy, paste and duplicate) in the test guide, in block 8 of the full round, and R62.6 now lists **Copy** (and no **Paste** or **Duplicate**) in the View menu of a zip project.

## Alterado

- Ctrl+C copies the selected markings and containers too (the element, to paste in the app), and the clipboard text is still the `mapping://` reference of each, one per line, and in a project without a folder the name each shows in the Tree; the notice is `Copied` or `n items copied`. With only an arrow, an annotation or a property selected it copies the reference as before.

- `dist/index.html` ceiling raised by 32 KiB, from 3,178,496 to 3,211,264, by the budget rule; above the limits, `bug` #4015 for the owner to review
- Test script text fixed after the tester round: R89.3 now pastes a marking that fits **Settings** (and shows the refusal of **Name**, which does not), R89.7 says the floating note is centered on the paste point, R89.10 compares the copies with each other (the set is centered and clamped in the container), the R89.15 Action asks for a project that is not a copy of the example, and R5.1 says what `resolve` returns. A test pins how a set keeps its offsets when it changes scale.

## Corrigido

- Closing review of the whole epic (`/code-review high`): Ctrl+D on a selection whose markings are not all siblings now always lands the copies beside the selection, and no materialized copy joins the stored parent of the last marking (a copy of a root marking no longer lands in a slot it never had).
- Ctrl+V after copying two or more items also works where the clipboard hands the text back with CRLF line ends (Windows).
- In a project without a folder, Ctrl+C in a focused property or annotation field is left to the browser instead of copying the selected marking.
- The "Copying images…" toast no longer stays on screen after the copy was placed.
- The paste model looks ids up through maps built once instead of searching inside loops (no change in behavior).
