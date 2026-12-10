# Window the other long lists: the List, Incomplete and Notices draw only the rows in view (stage #4262) — 2026-12-10 (épico `epic/long-lists-window`, PR #4905, MCP unchanged, schema v30 unchanged)

## Adicionado

- `npm run perf:app` measures "page switch, List open" and prints a "list drawn" column (the List's `data-drawn`): the longest long task of a page switch with the List open went from 853 ms (57,659 DOM nodes) to 200 ms (1,631 nodes), under the 300 ms target (#4799).

## Alterado

- The List, Incomplete and Notices draw only the rows in view on large projects (above 300 rows it keeps a few dozen in the DOM, with its header and the selection scroll working as before); a page switch with the List open no longer rebuilds thousands of rows (#4797, #4798).
- The run that holds the focused row keeps its key, so keyboard focus survives scrolling the row out of and back into the window (LW1, PR #4916; LW2, PR #4919).
- Script fixes after the tester round (CR1, PR #4941, #4936): R29.8 and R29.12 give the size through the `w` and `h` fields, and R92.5 asserts the focus on the item (`docs/TESTING.md` only).
