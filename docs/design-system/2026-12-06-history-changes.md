# Changes by page — 2026-12-06 (épico `epic/history-changes`)

## Pendências

- **`HistoryBar` (commit view):** when a commit is open as its diff against its parent, the bar gains a Before line (`[data-history-bar] [data-history-before]`, reusing `.history-bar-note`) that says the Before side is the parent and offers **Show this commit** (a button that opens the plain snapshot). The Both/Before/After group of the Canvas view is not shown in the commit view. Files: `src/ui/history/HistoryBar.tsx`, `src/ui/review/ReviewCanvasControls.tsx`. Update the `HistoryBar` entry and the review controls in the artifact.
- Page menu row's change chip (`.page-row-changes`, neutral: muted text on `--color-hover`), the deleted row (disabled, muted, with the `page-row-tag`) and the Page button's dot (`.page-trigger-dot`, `--color-accent`): add them to the Page menu entry (HC1).
- **Changes tool window** (`ToolWindow id="changes"`, left column, icon `compare`; stage #4338, HC4): a header (total, what is compared, counts by kind) over a tree list — a page row (name, count, the `.changes-row-tag` of a deleted page), its own changes, container rows (`IconButton` chevrons) and change rows with the neutral `ChangeKind` badge and one truncated line. Rows are `--row-height`, selected on `--color-selection`, the keyboard's row has an inset `--color-focus` ring. Files: `src/ui/history/ChangesWindow.tsx`, `src/theme/panels.css`. Add a Changes entry under tool windows in the artifact.
- Canvas "where it was" outline (`--cv-review-out`, dashed, selection stroke width, no handles or name tag) for a removed selected item in the After view; the dash is the removed review shape's (HC3).

## Sincronização

Versão 151 of the artifact **Mapping** (content and index in a single publish; index `lastChange` by Claude, via "Claude Code (epic history-changes)"). All four pending items were applied, touching only what the epic changed:

- `HistoryBar` guide and preview: the Before line (`[data-history-bar] [data-history-before]`, `.history-bar-note` with `.history-bar-note-text` and the **Show this commit** `Button`), its states and the narrow-window case; `ReviewViewToggle` guide: the Both/Before/After group is not shown in the commit view.
- `PageMenu` guide: the change chip (`.page-row-changes`), the deleted row (disabled, muted, `.page-row-tag`) and the Page button's dot (`.page-trigger-dot`, with the accessible name `page.picker.labelChanges`).
- `ToolWindow` guide: the Changes tool window (`id="changes"`, icon `compare`, left column): header, tree rows, states and keyboard row ring; `ChangeKind` guide now lists the Changes window among its users.
- `CanvasMarking` guide: the "where it was" dashed `cv-review-out` outline of a removed selected item in the After view.

Contrast checked in light and dark for every pair touched, with the values written in the guides: `color-text-muted` on `color-hover` 5.29:1 / 5.57:1, `color-accent-text` on `color-accent` 5.67:1 / 6.76:1, `color-accent` on `color-surface` 5.67:1 / 5.90:1, `color-text` on `color-selection` 13.39:1 / 10.50:1, `color-focus` on `color-selection` 4.59:1 / 4.57:1. No new token and no new icon.

## Ficou sem gravar

None.
