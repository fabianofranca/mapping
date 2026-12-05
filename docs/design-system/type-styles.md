# Type styles — [Não lançado] (épico `epic/type-styles`)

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
