# Review by origin — [Não lançado] (épico `epic/review-by-origin`, PR #5240, MCP 0.128.0, schema v32 unchanged, proposal format provisional)

## Alterado

- RV1: the review is named by where it came from (agent proposal, git merge, History comparison, restore): one header title per origin, Ours/Theirs for a merge, Before/After for History and restore, no note field for a non-agent review, a "New in this commit" badge in the Changes window and one pt-BR word for "changes" across the app.
- RV2: every change list shows one entry per item (a marking and its annotations are one) with a text badge (New, Changed, Removed), the tag set named by its field label and a chevron; a non-marking row expands Before and After inline, and the trailing "+" popover left the lists. The History commit counts and the Changes header count entries. MCP 0.128.0 (minor).
- RV3: the Details of an item in review show its fields first, read-only, with no "What changes" section or "Show all fields" button. A changed field has a warning background and a left bar; a click shows its previous value below it ("Before …"), and in an agent proposal also its decision, what the agent revised and the note. A new or removed item gets one "New" / "Removed" badge in its header.
