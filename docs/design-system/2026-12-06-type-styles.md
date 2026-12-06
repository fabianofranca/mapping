# Type styles — 2026-12-06 (épico `epic/type-styles`)

## Pendências

### ColorField and IconPickerField: new field controls (phase TS1)

Two field controls of the Details panel, built only from `src/ui/controls/` and the tokens, are not in the design system artifact yet:

- `ColorField` (the `color` field type, `formatVersion` 31): a color swatch plus a hex `TextField` (`#RRGGBB`, upper case on write), built like `MarkingColorField`.
- `IconPickerField` (the `icon` field type): a button that opens a popover grid of the library's icons, with a search `TextField` and a "None" choice; it lists the library's set only (project packs come in a later phase).

Both also serve as the cell editor of a `color` or `icon` column of a `table`. Each needs a guide entry (anatomy, states: empty, filled, invalid value, unknown icon placeholder, disabled) and a preview.

### Phase TS2 (schema 30, style model)

No design-system impact: the phase is model and format only (no component, token or screen).

### Phase TS3 (icon pack files)

No design-system impact: the phase is storage, session and model only (no component, token or screen).

### Phase TS4 (resolved values everywhere)

No design-system impact: the phase is model, engine and docs only (no component, token or screen).

### Phase TS5 (proposals, review and git merge)

No design-system impact: the review's Project group shows style and icon pack rows with the existing row; no new component or token.

### Phase TS6 (the MCP)

No design-system impact: the phase is MCP and docs only (no component, token or screen).

### Phase TS7 (the Style row, field marks and Palette style entries)

New pieces of the Details panel and the Palette, built only from `src/ui/controls/` and the tokens, are not in the design system artifact yet:

- **Style row** (`StyleField`): a label, a `Select` ("None", the type's styles and, when the host wires it, "Configure styles…") and, with a style, a summary line "Style: _name_ · n changes" with two small `Button`s, Reset (disabled with no change) and Detach. States: no style, style with no change, style with changes, disabled (read only).
- **Field marks** (`FieldStyleNote`, under a field that reads its style): "From style" (muted text with the style's name in its tooltip) while the value follows the style, or a dot (`.style-dot`) with "Differs from the style" and an `IconButton` (undo icon) that resets the field. Nothing without a style.
- **Palette style entries** (`.library-type-style`): a "Type · Style" row under each type with its own Add; the type picker lists the same rows.
- **IconPickerField with packs:** the popover is now sectioned (the library's set, then one section per pack with icons, each name written `<pack>:<name>`), one search across all sections, and "None".

Each needs a guide entry (anatomy, states) and a preview.

### Phase TS8 (the configuration window)

New pieces, built only from `src/ui/controls/` and the tokens (`src/theme/styleWindow.css`), are not in the design system artifact yet:

- **Configuration window** (`SpecConfigWindow`): a `Dialog` of size `lg` with `Tabs` Styles and Icons; reached from Specializations › Configure… and from the Style row's "Configure styles…".
- **Styles tab:** a type `Select` and "New style"; a list of the type's styles (a `Button` each with `aria-pressed`, "n markings" or "Not used", a red flag when a value is no longer valid) beside the selected style: name `TextField`, Duplicate, Delete (confirmation `Dialog` with `alert`), the preview (`StylePreview`, the component's drawing) and one row per field (`.style-field`: name, the **Linked**/**Copied** mark in `.style-mark`, a Clear `IconButton` when set, the field's editor, the invalid note). Groups "From the library" (one Add button per example style not in the project) and "Styles of types that no longer exist". States: no styles, style with invalid values, orphan style, read only.
- **Icons tab** (`IconPacksPane`): "New pack name" with the import button (needs a name), the converter's errors per file in a `notice-error` list, and one card per pack: name `TextField`, id, "Add SVG files…", Delete pack, and the pack's icons as `<pack>:<name>` rows each with a Remove `IconButton` (disabled for the last icon).

Each needs a guide entry (anatomy, states) and a preview.

### Phase TS9 (the guide, the example and the script)

No design-system impact: the phase is docs, an example library and a test script only (no component, token or screen).

## Sincronização

Gravado no artefato **Mapping** on 2026-12-06: version 148 (`1796523207-4b24`, before it `1796477947-d856`). New guides and previews were written for `ColorField`, `IconPickerField`, `StyleField`, `FieldStyleNote` and `SpecConfigWindow` (the last also covers `StylePreview` and `IconPacksPane`, with the Styles and Icons tabs, the delete confirmations and the read-only states). The Palette style entries (`.library-type-style`) went into the `CatalogWindow` guide and preview, the Configure… button into the `SpecsDialog` guide, and a pointer to the new Details pieces into the `PropertyGrid` guide. `Contraste.md` gained a new styles-and-configuration section with the new pairs in both themes, and `bundle.css` gained the app rules that were missing for these pieces (`.style-*`, `.color-input*`, `.icon-picker*`, `.icon-glyph`, `.library-type-style`, `.icon-pack*`). The previews were rendered in headless Chrome in the light and dark themes; no DS file was deleted. The "Map" of `docs/DESIGN-SYSTEM.md` got the rows of the new components.

## Ficou sem gravar

- A table row with `ColorField` or `IconPickerField` as a cell editor (`.grid-cell`) has no preview. Motivo: the preview would need the whole `TableEditor` markup; it is only described in the guides.
- `FieldStyleNote` inside `TableField` and `BoundTable` (the Table window) has no preview. Motivo: the same; only described in the `FieldStyleNote` guide.
- The real `StylePreview` (a rasterized library component) is a hand-drawn example SVG in the `SpecConfigWindow` preview. Motivo: the artifact does not run the app.
- The rules `.catalog-image-frame` and `.catalog-image` of `bundle.css` are out of date against the app (the bundle has `zoom: 0.5` and `color-canvas-bg`; the app has `color-preview-surface`, a frame without scroll and `max-width: 100%`). Motivo: other previews (`CatalogPage`) depend on them; the `SpecConfigWindow` preview overrides them locally in `.style-preview`.
- `.icon-picker-section`, `.icon-picker-heading` and `.icon-picker-none` have no CSS in the app, so with icon packs the picker sections collapse into one grid cell (the headings overlap). Motivo: an app CSS gap (phase TS7, `bug` #4385), not a DS one; the preview shows the app's state and, in a card labelled as this preview's own proposal, the expected layout.
- The selected style in the `SpecConfigWindow` list has only `aria-pressed`, with no visual mark. Motivo: an app CSS gap (phase TS8, `bug` #4385); the guide records it as a pending CSS item.
- The native color picker, the open `<select>` list and the hover tooltips have no preview. Motivo: native browser controls, not renderable in a static preview.
