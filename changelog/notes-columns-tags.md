# Table fields: custom columns, section rows and tags — [Não lançado] (épico `epic/notes-columns-tags`, PR #5199, MCP 0.127.0, schema v32)

## Adicionado

- Stage #5100 (integrated delivery with #5099, #5101 and #5102): each phase adds its items here.
- Field resources of the specialization format (B1, #5105): `placeholder` on a top-level `string` field (the hint shown while it is empty), `swatches` on a `color` field or column (1 to 24 distinct `#RRGGBB`, the palette the picker offers first), `$any` (a list of conditions, any of which holds) and `$style` (whether the annotation has a project style) in a `visibleWhen` of a top-level field or of a group, and a `map-values` migration step into a field that became a `color` (its targets are `#RRGGBB`; it covers the `enum` to `color` break). Each key below the new `formatVersion` is `only allowed with formatVersion 41` at its own path; `docs/spec.schema.json`, `docs/SPEC-FORMAT.md` and the specialization help carry them. Details does not pass the style to `$style` yet (a later phase wires it).
- Custom table columns and section rows, model (A1, #5109): an annotation or a style may carry `columns` (the user's own `string`, `number` or `boolean` columns of a `customColumns` table), and a table with `sections` holds section rows; add, rename, retype, move, remove and reset operations, three column invariants and the `column-type` pending item. Specialization keys `customColumns`, `sections` and `fixed` (format 41) in `docs/spec.schema.json` and `docs/SPEC-FORMAT.md`; `docs/FORMAT.md` has "Fields of v32".
- Component expressions `$placeholder` and `$inkOn` (B2, #5106; component `formatVersion` 4 stays): `{ "$placeholder": "<field>" }` draws a field's `placeholder` on the editor canvas only (every export, MCP render, viewer, preview and the layout get `""`, so no size depends on it), and `{ "$inkOn": <color> }` gives a text color with contrast 4.5:1 or more over a color, keeping its hue (`src/model/inkOn.ts`). `docs/component.schema.json`, `docs/COMPONENT-FORMAT.md` and the `spec-author` skill carry them.

## Alterado

- Specialization format version 41 (provisional until the closing; B1, #5105): `SPEC_FORMAT_VERSION` and `SPEC_FIELD_RESOURCES_FORMAT_VERSION` are 41, the one gate that every later phase of the stage reads. MCP 0.127.0.
- Schema 32 (A1, #5109): `SCHEMA_VERSION` is 32 with the empty migration v31 → v32 (the new keys are absent); an older app opens a v32 project read-only. The invalid-project fixtures are regenerated at 32.
