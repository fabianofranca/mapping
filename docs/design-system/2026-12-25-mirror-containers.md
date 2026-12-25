# Mirror containers — 2026-12-25 (épico `epic/mirror-containers`)

## Pendências

- **Canvas title of a mirror** (MI3): a mirror without a name is titled "Mirror of <original>" / "Espelho de <original>" (key `canvas.mirrorTitle`) on the existing image title; same tokens, no new component.
- **`mirror` icon** (decision 13): on the canvas, a named mirror shows the `mirror` icon before its name, as tall as the title's line (`type.image.line`), in the name's color with the same surface halo; an unnamed one reads "Mirror of <original>" with no icon. The faded layer of what leaves and the read-only previews draw the same title and the original's image or background; image export and the `render_*` tools draw no container title, as before.
- **`mirror` icon** (decision 13, MI6): new shape in `src/ui/icons.tsx` (axis and two facing triangles), used before the name in the Marking tree's container row.
- **Details "Mirror" section** (MI6): a collapsible `Section` with "Mirror of: <original>" and the "Go to the original" button, or the "Mirrors" list on the original; it reuses the variants section's classes (`.variants-section`, `.variants-list`, `.variants-row`), no new tokens.
- **"Follows the original" in settings fields** (MI6): density, direction, drawing mode axes and chosen container classes of a mirror are a disabled `Select` with that single option.
- **"Create mirror" in a container's menu** (MI6): a new entry after Duplicate in the canvas context menu and the tree row's ⋯ (`src/ui/CopyActions.tsx`, key `mirror.create`); a standard menu item, no shortcut.
- **Delete dialogs naming mirrors** (MI6): deleting a container or a selection adds "N mirror(s) and N marking(s) over them also go away." (`src/app/EditorDialogs.tsx`), and "Delete page" says it also deletes the mirrors on other pages (`src/ui/DeletePageDialog.tsx`).
- **What a mirror does not offer** (MI6): no Size line, no background field and no "Link to a variant…" button, and a mirror is not a variant candidate (`src/ui/SelectionPanel.tsx`, `src/ui/ContainerVariantsSection.tsx`).
- **Proposal review of mirrors** (MI4, MI3): a created mirror reads "Mirror of: <name>" (`src/ui/review/changeText.ts`), removing an original lists the removal of its mirrors, and in the "Both" view the empty-canvas notice no longer covers removed containers (`src/app/Editor.tsx`).

## Sincronização

Gravado no artefato **Mapping** on 2026-12-25: version 190 (guides, previews and index in one version; the `mirror.svg` asset uploaded just before it) and version 191 (`PageDialogs` and the index, after the review reworded the "Delete page" mirror warning).

- `Icons`: new `mirror.svg` in the group and its use in the guide; the guide's glyph count is now 95.
- `Container` (guide and preview), `Canvas.md` and `Conceitos.md`: the mirror, its live content, the tap that selects the mirror, and the title with the icon or "Mirror of <original>".
- `TreeRow` (guide and preview): the `mirror` icon in a mirror's row.
- `Menu` (guide and preview): "Create mirror" after Duplicate.
- `ContainerVariantsSection`: the "Mirror" section (`ContainerMirrorSection.tsx`, described here because it reuses the variants section's classes; no new DS component) and no variant linking on a mirror.
- `MarkingPanel`, which also describes the container panel: the "Follows the original" disabled fields and no Size line or background.
- `ConfirmDialogs` (guide and preview) and `PageDialogs`: the paragraphs about mirrors.
- `Revisao.md`: the review of mirrors and the empty-canvas notice in the "Both" view.

No new token or component. The titles use existing pairs, checked in light and dark: `color-text` and `color-text-muted` over the `color-surface` halo (16.56:1 and 6.00:1 light; 13.56:1 and 6.39:1 dark). The changed previews were not rendered in a browser.

## Ficou sem gravar

None.
