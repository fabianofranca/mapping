# Queue frees stages held by false file conflicts — [Não lançado] (épico `epic/false-file-conflicts`, PR #4114, MCP unchanged, schema v29 unchanged)

Stage #4097.

## Alterado

- FC1 (`painel.py`): the `(append)` marker after a citation of `toca=` (`tests/x.test.ts (append)`) frees a shared pair when either side marks it, in `vagas:`, `começar agora:`, the early start, the graph and `conflito`; pairs with a common or unknown format and pairs that both change the schema ignore it.
- FC4 (`detalhar-backlog`, `docs/FLOW.md`, `supervisionar-fila`): the detailing writes `(append)` after a citation a phase only appends to (never on a new file, a changed function or rule block, a schema or format change, or a rewrite), and `supervisionar-fila` no longer sends a type B request for a stage held only by file: the coordinator checks it itself.
