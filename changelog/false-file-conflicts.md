# Queue frees stages held by false file conflicts — [Não lançado] (épico `epic/false-file-conflicts`, PR #4114, MCP unchanged, schema v29 unchanged)

Stage #4097.

## Alterado

- FC1 (`painel.py`): the `(append)` marker after a citation of `toca=` (`tests/x.test.ts (append)`) frees a shared pair when either side marks it, in `vagas:`, `começar agora:`, the early start, the graph and `conflito`; pairs with a common or unknown format and pairs that both change the schema ignore it.
- FC2 (`painel.py`): `pair <folder> '#E' '#N' (free=<citations> | real=<citations> | --checking) [evidence="…"]` records a pair verdict in `meta.conflictPairs`; a `free` citation frees exactly that pair in `vagas:`, `começar agora:`, the early start, the graph and `conflito --pasta` (a third stage that shares it still holds), and a change of a ficha's `toca=` voids the verdicts of its row.
- FC3 (`painel.py`): `show` prints `check conflicts: #E with #N: <c1>, <c2>; …` (or `none`), and `apply`, a lone `row` that writes `stage` or `status` and `merged` print it when it is not `none`: every pair and every shared counted citation of a candidate held only by file that the classifier must check, never a pair a verdict cannot free (a `?`, an exclusive stage, a common or unknown format, both schemas), a pair judged `real`, or one under `pair --checking` for less than 60 minutes. The write that starts a stage stamps the row field `freed` (`#N:<citation>:append|pair`), which `show '#n'` prints with the row's pair verdicts and `reentra` clears.
- FC4 (`detalhar-backlog`, `docs/FLOW.md`, `supervisionar-fila`): the detailing writes `(append)` after a citation a phase only appends to (never on a new file, a changed function or rule block, a schema or format change, or a rewrite), and `supervisionar-fila` no longer sends a type B request for a stage held only by file: the coordinator checks it itself.
