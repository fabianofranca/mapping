# Changes by page — [Não lançado] (épico `epic/history-changes`)

## Pendências

- **`HistoryBar` (commit view):** when a commit is open as its diff against its parent, the bar gains a Before line (`[data-history-bar] [data-history-before]`, reusing `.history-bar-note`) that says the Before side is the parent and offers **Show this commit** (a button that opens the plain snapshot). The Both/Before/After group of the Canvas view is not shown in the commit view. Files: `src/ui/history/HistoryBar.tsx`, `src/ui/review/ReviewCanvasControls.tsx`. Update the `HistoryBar` entry and the review controls in the artifact.
- Page menu row's change chip (`.page-row-changes`, neutral: muted text on `--color-hover`), the deleted row (disabled, muted, with the `page-row-tag`) and the Page button's dot (`.page-trigger-dot`, `--color-accent`): add them to the Page menu entry (HC1).
- Canvas "where it was" outline (`--cv-review-out`, dashed, selection stroke width, no handles or name tag) for a removed selected item in the After view; the dash is the removed review shape's (HC3).
