# Merge review in its own words — [Não lançado] (épico `epic/merge-own-words`, PR #5752, MCP 0.139.2, schema v35)

## Corrigido

- After a merge review or a restore, the bottom panel no longer stays on Proposals: the review closes it and gives it back as it was. **Review** on a merge with no conflict waits for the merged project before it opens.
- A merge review no longer says accept, reject or undecided, anywhere (header, bar, exit dialog, popovers, image comparison, replacement card, legend, notices, announcements, status bar): it says Ours, Theirs, Edited and no choice, and no green or red marks a side.
- The side badges of the Changes window are readable in both themes.
- An edited value that does not fit its field (number, date, color, option, reference, tag or table column) or a blank name is refused and never written; an edited name loses the spaces around it.
- After Save the canvas draws the edited value, and an edited conflict reads **Edited**, never Theirs. The side buttons of a level keep it and say how many they kept.
- Choosing a side on another change no longer drops an edit through a dependency.
- The fields that came in directly are marked in Details.
- **Only changed** hides everything that did not change, not only pairs and typed fields, in every review.
- **Coming in directly** keeps its rows while it compares again, instead of flashing.

## Alterado

- The Changes window of a merge lists each change once, under **Conflicts** or **Coming in directly**, with its place on a second line and the keyboard shortcuts at its foot. Proposals lists only agent proposals.
- A conflicting field in Details shows the value that will be used and a list to choose it by tapping (Ours, Theirs, another value…, with Base for reference), in place of the struck previous value.
- **Another value…** edits every field type with its own control; a table is edited in the Table window as a draft. In every review the button of a table field reads **Open table**.
- In a merge, `1` chooses Ours and `2` chooses Theirs; `A` and `R` do nothing.
- A restore is reviewed in the Changes window, with a decision badge on each row.
- MCP 0.139.2 (patch): the guide says an edited value can be of any field type. No tool, schema or format change.
