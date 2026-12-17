# Arrows and composition — [Não lançado] (épico `epic/arrows-and-composition`, PR #5420, MCP 0.132.0, schema v32)

## Adicionado

- _(each phase adds its item)_

## Removido

- The MCP tool `search_components`, its `sheet` block and its tests: to choose a type by its purpose, an agent reads the field sheet and `get_component`, and looks with `render_catalog` (#5417).
- The MCP tool `translate_roles` and the role tree it took (`docs/TREE-FORMAT.md`, "Role trees"): an agent builds a screen from `get_pattern`, `get_tree` and the field sheet of the library, and writes the tree in the library's own types.

## Alterado

- An arrow with no route of the person's (`points` empty) now goes around the other screens of its page, in all three styles (`elbow`, `curve`, `straight`), in the app and in `render_page`; the route is derived and never stored, and an arrow that crosses no screen, one with both ends in one screen and one the person routed draw as before (#5409).
- The agent guide's "Building a screen" and the `screen-builder` skill have seven steps: building the states of a screen is no longer a step, nor "Every state of the data covered" a checklist line. The how-to of a state stays as a resource, for when the person asks for it ("Linking variants" in the guide, "States, when the person asks." in the skill), and the Team example shows its main state and, because the person asked, its empty state (#5415).
- "When the library lacks something" (guide and skill): the agent builds with what the applied libraries offer, what their components accept included, tells the person when the screen is limited to it and marks a gap with a plain marking with a free annotation and a conversation; a missing piece is library work, done when the person asks. The guide's "The project's own pieces" section and the matching best practice are gone: the example library moved to "Writing a library", and the design guide's "Data visualization" paragraph lost its sentence on pieces of the project's own (#5415).
- `list_patterns` lists without a question: no `query` argument, and no `score`, `why`, `query`, `interpreted`, `unmatched` or no-match `hint` in the answer. Patterns come in the libraries' and file order and the project's screens in project order; `containerClasses` and `limit` (`more`) work as before. The Catalog's pattern search in the app still ranks by its search text.
- The measured size of the tool list is lower: `translate_roles` is gone from it.
- On the canvas, the bends of an arrow that goes around the screens are its handles: dragging one keeps the route the person saw plus their change after a reload, and removing every point (or the double click on an `elbow`'s segment) brings the route around back; moving a screen redraws only the arrows near it (#5414).
- The measured size of the tool list is lower: `translate_roles` and `search_components` are gone from it.
- The agent guide ("Typical flow", "Viewing the images", "Assembling a container with components", "Building a screen" step 4, "From a reference image" and "Sources of structure"), the `screen-builder` skill and the `spec-author` skill (12e) say what there is to choose a component with: the field sheet (`list_components` with `fields`), `get_component` (its document, `usage`, examples) and `render_catalog` with the chosen `types`. `usage` is reading, for `get_component` and the Catalog's search. The `list_components` and `render_catalog` descriptions, the server instructions, `docs/MCP.md`, `docs/SPEC-FORMAT.md`, `docs/ARCHITECTURE.md` and `libraries/README.md` follow. The engine behind the Catalog's search keeps only the ranking it reads (each match's type and reasons); the scope helpers moved to `mcp/libraryScope.ts`. The scripts R81 (8 steps), R127 (33) and R134 (28) lost the steps that called the search (#5417).
