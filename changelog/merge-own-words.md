# Merge review in its own words — [Não lançado] (épico `epic/merge-own-words`, PR #5752, MCP 0.138.1, schema v34)

## Corrigido

- Stage #5731 (integrated delivery with #5732, #5733, #5734 and #5735). MCP 0.138.1 (patch, provisional until the closing). No schema or format change. The entries are below, phase by phase.

- **C1 (#5741).** A merge review says Ours, Theirs, Edited and no choice on the header, the bar, the exit dialog, the undo line, the announcements, the problem notices and the status bar, never accept, reject or undecided; its mark and progress bar are blue (no green or red marks a side). Agent proposals, History and restore are unchanged.
- D1 (#5744): in a merge review, an edited value that does not fit its field (a bad number, date, color, option, reference or tag, or a blank name) is refused and never written; an edited name loses the spaces around it; after Save the canvas draws the edited value; and choosing a side on another change no longer drops an edit.
- B1 (#5739): in a merge review, the Changes window lists each change once, under Conflicts or Coming in directly, with its place on a second line; the "new conflicts" notice is at the top of the window.
- B2 (#5740): in a merge review, "Coming in directly" keeps its rows while it compares again, and the project at `HEAD` is read once per `HEAD` (#5295).
- D2 (#5745): in a merge review, an edited conflict reads Edited (never Theirs) in the header and in Changes; Ours, Theirs, All ours, All theirs, the decision keys, the problem notices and the replacement card keep it and say how many they kept.
- A3 (#5743): a restore is reviewed in the Changes window, with the bottom panel closed; a page or any other row that is not an item expands with Accept and Reject, and each row shows Undecided, Accepted, Rejected or Mixed.

## Alterado

- D3 (#5746): in a merge review, a conflicting field shows the value that will be used, tagged Ours, Theirs, Edited or No choice, with a list below it that is decided by tapping a line (Ours, Theirs, another value…, and Base for reference). Fields with no choice start open; "Show previous" reads "Show values" / "Hide values"; the struck "Before" and the Ours | Theirs | Edit control leave the field. Agent proposals, History and restore are unchanged.
- D5 (#5748): in a merge review, "another value…" on a table shows the row count and **Open table**: the Table window edits it as a draft (cells, rows, nested tables, object cells), written only on Save. In every review the field's button reads **Open table** and opens the window read only.
- E1 (#5749): in a merge review with the repository connected, Details marks each field that came in directly (a thin blue bar and the tag Theirs); its arrow opens Ours, Theirs and Base, read only. An item with only such changes has "Only changed" and "Show values". The style row has its change mark, also in agent proposals.
- E2 (#5750): **Only changed** in a review now hides everything that did not change, not only pairs and typed fields: the marking's own rows, whole sections (Marking, Anchor, Child layout, In the parent, Perspectives, Arrows), unchanged annotations and layers left empty. The header, Other changes and the identity stay; new and removed items stay whole. It means the same in agent, merge, restore and History reviews.
