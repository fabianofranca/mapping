# Merge review in its own words — [Não lançado] (épico `epic/merge-own-words`)

## Pendências

- **C1.** `DecisionMark` gains `tone="merge"` (dashed, check or half; accent when chosen or partial, muted with no choice). The review progress bar has a merge form with one accent part (`review-progress-chosen`). A merge header writes only the counts that are not zero. Existing tokens only.
- Changes window of a merge review (B1, #5739): a two-line change row (the text, then the place and the side badge at its end); no page tree, only the group headers Conflicts and Coming in directly; the "new conflicts" one-line notice at the top of the window.
- Edited merge conflicts (D2, #5745): the side badge gains the **Edited** state; a toast ("1 edited conflict kept") says what a side button kept. Existing tokens and toast only.
- Changes window of a restore review (A3, #5743): a decision badge (`.changes-row-state`: Undecided, Accepted, Rejected, Mixed) on each row, using the existing success and danger tokens.
