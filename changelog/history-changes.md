# Changes by page — [Não lançado] (épico `epic/history-changes`, PR #4420, MCP unchanged, schema v30 unchanged)

## Adicionado

- Stage #4338 in progress: details are filled in as the phases land.
- The Page menu counts each page's changes in a review (a chip on every row with changes, a move counts on both pages) and the Page button shows a dot while another listed page has changes (HC1).
- Pages a proposal deletes are listed last in the review's Page menu, disabled and tagged "Deleted in this proposal" (HC1).
- In a review's After view, selecting a removed marking or container outlines where it was, dashed, and framing goes there (HC3).

## Alterado

- A tap on a commit in the History window now opens its diff against its parent on the Proposed side (the commit view), instead of the plain snapshot: the review's markers show what the commit changed, and the first commit is read against an empty project.
