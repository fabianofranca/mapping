# View by default — [Não lançado] (épico `epic/view-by-default`)

## Pendências

- The disabled state with the "Available in Edit" hint (`editor.editOnly`, native `title`) on `MarkingPanel`, `SelectionPanel`, `ArrowPanel`, `MultiSelectionPanel` and the Catalog's Add (`library.editOnly`). No new component or token; to review with the toggle's DS pass (VE3).
- `CanvasFilterPanel` (ex-`ViewModePanel`, `src/ui/CanvasFilterPanel.tsx`): the eye `IconButton` trigger in the canvas bar and the popover with Elements (five checkboxes) and Drawings (one per specialization that draws), no footer. No new token.
- `IconButton` prop `marked`: an accent dot (`.icon-button-marked`, `--color-accent`) while the filter has anything unchecked. To review with the toggle's DS pass (VE3).
- `StatusBar`: the mode item (`ViewModeItem`) was removed.
- The Settings dialog without **Show arrows** (the filter's Arrows decides).
- The main bar's View | Edit toggle (`ViewEditToggle`): a `Segmented` with icon and text (`eye`, `edit`) and the group label `editor.canvasModeGroup`, the first control of the bar. `Segmented` gains `compact` (below 1199 px only the icons show, the text stays in the DOM visually hidden, `.segmented-compact`) and a per-item `tooltip` (the disabled Edit says why). No new token.
