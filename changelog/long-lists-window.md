# Window the other long lists — [Não lançado] (épico `epic/long-lists-window`, PR #4905, MCP unchanged, schema v30 unchanged)

## Adicionado

- `npm run perf:app` measures "page switch, List open" and prints a "list drawn" column (the List's `data-drawn`): the longest long task of a page switch with the List open went from 853 ms (57,659 DOM nodes) to 200 ms (1,631 nodes), under the 300 ms target (#4799).

## Alterado

- The List, Incomplete and Notices draw only the rows in view on large projects (above 300 rows it keeps a few dozen in the DOM, with its header and the selection scroll working as before); a page switch with the List open no longer rebuilds thousands of rows (#4797, #4798).
