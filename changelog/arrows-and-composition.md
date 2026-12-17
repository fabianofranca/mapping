# Arrows and composition — [Não lançado] (épico `epic/arrows-and-composition`, PR #5420, MCP 0.132.0, schema v32)

## Adicionado

- _(each phase adds its item)_

## Removido

- The MCP tool `translate_roles` and the role tree it took (`docs/TREE-FORMAT.md`, "Role trees"): an agent builds a screen from `get_pattern`, `get_tree` and `search_components`, and writes the tree in the library's own types.

## Alterado

- `list_patterns` lists without a question: no `query` argument, and no `score`, `why`, `query`, `interpreted`, `unmatched` or no-match `hint` in the answer. Patterns come in the libraries' and file order and the project's screens in project order; `containerClasses` and `limit` (`more`) work as before. The Catalog's pattern search in the app still ranks by its search text.
- The measured size of the tool list is lower: `translate_roles` is gone from it.
