# Component search and catalog sheet — [Não lançado] (épico `epic/component-search`, PR #4049, MCP 0.102.0, schema v29 unchanged, specialization `formatVersion` 30, component `formatVersion` 4 unchanged)

## Adicionado

- Specialization `formatVersion` 30: a type may declare `usage`, when to use it. It holds `when` and `whenNot` (one text of up to 400 characters each), `aliases` (up to 16 other names people ask for the type by), `emphasis` (a level `high`, `medium` or `low` for the type, or `{ field, high?, medium?, low? }` by the options of one of its enum fields) and `related` (up to 12 types it is confused with or used next to). The key is kept as written and is outside the version contract, and a type without it is never an error or a warning. Below version 30 it gives `only allowed with formatVersion 30`.
- `validate_library` and `validate_specialization` count in their `spec` block, in `usage`, the types with a `component` that declare it, and `get_component` returns `usage` as written.
- The shared `ui` library (version 3, `formatVersion` 30) declares `usage` on its 27 types, as the reference of the key; `blocks` stays without it.
- The neutral vocabulary gains the kind `component` (24 groups: `screen`, `app-bar`, `list-item`, `card`, `empty-state`…) and new terms in six `role` groups (`fab`, `text entry`, `segmented control`, `bottom sheet`, `bottom navigation`, `loading indicator`…), with `nameReading` and `componentKindOf`, and the stop words in one shared list.
- `typeProfile(type)` says what a type is: its role (declared, else inferred from its id and name), its component kind and its emphasis (declared in `usage`, else inferred from its enum fields), each with its source.

- `search_components`: the types of a library for a purpose, in one read-only call. The question is split into units and each type is scored by where the words match (name, aliases, role, kind, `usage.when`, emphasis, description, fields, options, slots, document, examples), with the weights in `docs/MCP.md`; the answer lists each match with `why`, `when`, `whenNot`, `related`, the `values` that answer the question and what it takes to instantiate the type (`slots`, `required`, `examples`, `hasDoc`), and `libraries[].usage` counts the types that declare `usage`. Filters by `role`, `kind`, `emphasis`, `containerClasses` and `layer`; a library with no `usage`, description or document still answers. `list_components` and the server instructions point to it.

## Alterado

- The `dist/index.html` ceiling rose 16 KiB, from 3211264 to 3227648, by the budget rule; above the limits, `bug` #4054 for the owner to review.
- The primary actions the server infers (`resolveDesign`, `get_design_guidance`) now read a declared `usage.emphasis` first, and a name is read once over roles and component kinds: an `action-bar` is no longer a button, and a library that declares `usage` (the `ui` fixture) gives the same primary actions without its `design` section.
