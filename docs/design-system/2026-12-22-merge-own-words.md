# Merge review in its own words — [Não lançado] (épico `epic/merge-own-words`)

## Pendências

- **C1.** `DecisionMark` gains `tone="merge"` (dashed, check or half; accent when chosen or partial, muted with no choice). The review progress bar has a merge form with one accent part (`review-progress-chosen`). A merge header writes only the counts that are not zero. Existing tokens only.
- Changes window of a merge review (B1, #5739): a two-line change row (the text, then the place and the side badge at its end); no page tree, only the group headers Conflicts and Coming in directly; the "new conflicts" one-line notice at the top of the window.
- Edited merge conflicts (D2, #5745): the side badge gains the **Edited** state; a toast ("1 edited conflict kept") says what a side button kept. Existing tokens and toast only.
- Details of a merge conflict (D3, #5746): the field's box (value and side tag, stacked for long text, person and object), the list of options (a radio group of full-width lines with a dot, the Base line below) and the value looks by field type (color dot, icon, tag chips, person, reference, "N rows", object subfields, the three-line changed excerpt). Existing tokens and `Button` only.
- Changes window of a restore review (A3, #5743): a decision badge (`.changes-row-state`: Undecided, Accepted, Rejected, Mixed) on each row, using the existing success and danger tokens.
- Table window on a merge draft (D5, #5748): a line at the top (`.table-draft-line`); **Open table** in every review and on the Edit line; column actions hidden. Existing tokens and `Button` only.
- Fields that came in directly (E1, #5749): a field marked with a thin blue bar (`--color-accent`, 2px, no background) and the **Theirs** tag; its open area lists Ours, Theirs and Base with no control. Existing tokens only.
- **Only changed** over the whole Details panel (E2, #5750): the existing checkbox now removes unchanged rows, sections and annotations. No new token or component.
- Proposals window during a merge or restore review (A1, #5756): the list of agent proposals, with **Review** disabled and its reason in the tooltip. Existing tokens and components only.
- Side badges and Changes foot (C2, #5814): badge text `--color-accent` on `--color-selection` (`--color-bg` on a selected row), No choice and Mixed `--color-text-muted` on `--color-hover`; the shortcut foot of the Changes window; `1` / `2` on the **Ours | Theirs** tooltips.
- **Edit** of a merge conflict (D4, #5822): the field's own control inside the option list, with the error under it and Save and Cancel. Existing tokens and `Button` only.
- Integration sweep (#5731): `MergeSide` has two segments (no **Edit**); in a merge every decision control, popovers and image comparison included, is **Ours | Theirs**, and `DecisionMark` uses `tone="merge"` in the popover, the field mark and the replacement card. No new token or component.
