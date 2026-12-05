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
