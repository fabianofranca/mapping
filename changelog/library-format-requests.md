# Library format requests — [Não lançado] (épico `epic/library-format-requests`, PR #5260, MCP 0.129.0, schema v32 unchanged, spec format 42 provisional)

## Alterado

- Provisional entry: each phase adds its item here.

## Adicionado

- Component format `formatVersion` 4: the `$sum` expression adds a number expression over the rows of a `table` field (`field`, `template`, `range` `all`, `before` or `through`); `before` and `through` are the running sum inside a `repeat` over the same table, so a donut is drawn from one `table` with no auxiliary numeric fields. No format version raise; `validate_library` reports a `$sum` over a field that is not a table as `library.sumNotTable` (phase C1 of #5128).
- Component format `formatVersion` 4: `layout.itemSize` on a `row`/`column` slot (`"fill"`, a number of px or an expression) imposes each child's size on the main axis whatever its own `sizing`, `weight` or floors, as a pager does; the overflow is intended (cut by the slot's `clip`, no `component-overflow`), a `"fill"` in a `hug` slot keeps each child's size with the warning `itemSize fill inside hug: using the child's size`, and `wrap`, `grid` and `none` refuse it. No format version raise. Works in the app, the MCP and `layoutScreen` (phase C2 of #5128).

## Corrigido

- A `fill × hug` text inside a `hug` box that the image's edge (or its own parent) limits is now as tall as its lines at the width it gets, and the box and the siblings follow in the same layout call: a five-line label no longer comes out one line tall (#5133).
- `validate_library` level 3 and `plan_library_update` draw the inner components of `component` nodes with the library's icons and inline formats, so an inner `icon` node no longer gives a false `unknown icon` warning (a real unknown icon still warns once) (#5138).
- `search_components` and the Catalog no longer infer an emphasis from an `enum` of icon names or color roles: an enum whose key does not read as an emphasis field counts only when every option reads as an emphasis level (#5139).
