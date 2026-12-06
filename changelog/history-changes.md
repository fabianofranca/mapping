# Changes by page — [Não lançado] (épico `epic/history-changes`, PR #4420, MCP unchanged, schema v30 unchanged)

## Adicionado

- Stage #4338 in progress: details are filled in as the phases land.
- The Page menu counts each page's changes in a review (a chip on every row with changes, a move counts on both pages) and the Page button shows a dot while another listed page has changes (HC1).
- Pages a proposal deletes are listed last in the review's Page menu, disabled and tagged "Deleted in this proposal" (HC1).
- The Changes window in the History view: a left tool window, opened in place of the Tree with every History view and closed by **Back to the project**, that says what is compared and the counts and lists the changes by page and container, each on one line with its kind; a row goes to its page, item and frame, and a deleted page's row shows the Before side (HC4).
- In a review's After view, selecting a removed marking or container outlines where it was, dashed, and framing goes there (HC3).
- Test script R104, "Changes by page in the History view" (14 steps, in full-round block 7): the Changes window, the Page menu's chips, a deleted page, the Before line, the "where it was" outline, restore and pt-BR (HC5).

## Alterado

- The `dist/index.html` ceiling went up 16 KiB, from 3473408 to 3489792, by the budget rule; above the limits, `bug` #4437 for the owner to review.
- The `dist/index.html` ceiling went up 16 KiB, from 3506176 to 3522560, by the budget rule, on top of the ceiling `main` brought (the first raise of this epic, from 3473408 to 3489792, is already covered by it; `bug` #4437 stays for the owner to review).
- A tap on a commit in the History window now opens its diff against its parent on the Proposed side (the commit view), instead of the plain snapshot: the review's markers show what the commit changed, and the first commit is read against an empty project.
