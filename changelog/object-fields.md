# Native `object` field type: composite and polymorphic properties — [Não lançado] (épico `epic/object-fields`, PR #4637, MCP 0.111.0, schema v30)

## Adicionado

- The `object` field type in specialization `formatVersion` 35: a field with inner `fields` holds a nested object (a composite or polymorphic property), at the top level, inside another object and as a `table` column. An inner field's `visibleWhen` reads its siblings of the same object, `required` with `visibleWhen` means required only while visible, and objects and tables share one cap of 4 levels. `validate_specialization` and the app's import accept it; the JSON Schema, the Help and the `spec-author` skill describe it.

- Object values in the project (stage #4557, phase OB2): an annotation stores an `object` field as a nested object; the defaults, writes (`setFieldValue` with a dotted path), the row operations through objects, `_id` uniqueness, references to a tagged subfield (dotted `FieldRef` key), pending items per subfield (a required subfield is pending only while it is shown), the one-line display, type styles, `get_code_hints` arguments, the free version and the proposal comparison all read it.

- A component reads an `object` field with a dotted `$field` (stage #4557, phase OB5): `{ "$field": "variant.category" }`, also in `$has`, `$eq`, `$switch` (`variant.kind`) and the boolean `$field`, in the app canvas and the Catalog, the viewer and the MCP drawing. An absent part draws the `default`; `repeat.field` may name a table inside an object, a `component` node may pass an object on, and an enum inside an object can pick an instance-swap `id`. `validate_library` warns about a dotted path the type does not have, does not report an object read through any path as unused, and checks `preview` and `examples[].values` objects at every level.

## Alterado

- The `dist/index.html` ceiling rose by 16 KiB, from 3604480 to 3620864, by the budget rule.

- The error `spec.tableTooDeep` is now `spec.nestingTooDeep` ("a field nests at most 4 levels of tables and objects; the top-level field is level 1"): the depth cap of nested tables now counts objects too. The MCP server accepts specializations up to `formatVersion` 35.

- Stage in progress (#4557): the native `object` field type with inner `fields`, `visibleWhen`, `default`, `table` and dotted `$field` access. The entries of each phase are added as the phases land.
