# Native `object` field type: composite and polymorphic properties — [Não lançado] (épico `epic/object-fields`, PR #4637, MCP 0.111.0, schema v30)

## Adicionado

- The `object` field type in specialization `formatVersion` 35: a field with inner `fields` holds a nested object (a composite or polymorphic property), at the top level, inside another object and as a `table` column. An inner field's `visibleWhen` reads its siblings of the same object, `required` with `visibleWhen` means required only while visible, and objects and tables share one cap of 4 levels. `validate_specialization` and the app's import accept it; the JSON Schema, the Help and the `spec-author` skill describe it.

- Object values in the project (stage #4557, phase OB2): an annotation stores an `object` field as a nested object; the defaults, writes (`setFieldValue` with a dotted path), the row operations through objects, `_id` uniqueness, references to a tagged subfield (dotted `FieldRef` key), pending items per subfield (a required subfield is pending only while it is shown), the one-line display, type styles, `get_code_hints` arguments, the free version and the proposal comparison all read it.

- Object fields in the MCP, conversations and plugins (stage #4557, phase OB3): a subfield of an `object` field has its own address (`…/a/<code>/f/variant/f/category`, one `/f/<key>` per level, at most 4 containers), a table inside an object is `…/f/filters/f/chips/r/<row>`, and an address below a row resolves as the row. `resolve` returns `kind` `field` with the dotted `key` for a subfield and `kind` `row` with `cell` and `cellValue` below a row; `open_thread` anchors a subfield as a `field` with the dotted `key` (a subfield inside a row anchors at the row); `refs`, `backlinks` and the reads return objects as nested objects. In the batch, `create_annotation` and `update_annotation` merge an object by key at every level (`null` clears a subfield or the whole object), `create_annotation` fills the defaults and a tagged subfield is a reference target (`{ annotation, key: "form.fieldName" }`). The plugin `input` gives objects as nested values and a `parse` result writes them like the batch (the contract stays 1).

## Alterado

- The `dist/index.html` ceiling rose by 16 KiB, from 3604480 to 3620864, by the budget rule.

- The error `spec.tableTooDeep` is now `spec.nestingTooDeep` ("a field nests at most 4 levels of tables and objects; the top-level field is level 1"): the depth cap of nested tables now counts objects too. The MCP server accepts specializations up to `formatVersion` 35.

- Stage in progress (#4557): the native `object` field type with inner `fields`, `visibleWhen`, `default`, `table` and dotted `$field` access. The entries of each phase are added as the phases land.
