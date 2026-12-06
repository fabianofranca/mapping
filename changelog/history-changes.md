# Changes by page — [Não lançado] (épico `epic/history-changes`, PR #4420, MCP unchanged, schema v30 unchanged)

## Adicionado

- Stage #4338 in progress: details are filled in as the phases land.
- The Page menu counts each page's changes in a review (a chip on every row with changes, a move counts on both pages) and the Page button shows a dot while another listed page has changes (HC1).
- Pages a proposal deletes are listed last in the review's Page menu, disabled and tagged "Deleted in this proposal" (HC1).
- The Changes window in the History view: a left tool window, opened in place of the Tree with every History view and closed by **Back to the project**, that says what is compared and the counts and lists the changes by page and container, each on one line with its kind; a row goes to its page, item and frame, and a deleted page's row shows the Before side (HC4).
- In a review's After view, selecting a removed marking or container outlines where it was, dashed, and framing goes there (HC3).

## Alterado

- Teto do `dist/index.html` subiu 16 KiB, de 3473408 para 3489792, pela regra do orçamento; acima dos limites, `bug` #4437 para o dono revisar.
- A tap on a commit in the History window now opens its diff against its parent on the Proposed side (the commit view), instead of the plain snapshot: the review's markers show what the commit changed, and the first commit is read against an empty project.
