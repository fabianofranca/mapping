# Proposal review slow on large proposals; Exit review enabled while applying — 2026-12-03 (épico `epic/review-speed`, PR #3765, MCP 0.92.1, schema v29)

MCP patch, schema unchanged. Stage #3750.

## Corrigido

- **Exit review** and the exit dialog's **Exit anyway** are disabled while the accepted changes are applying, and the review cannot be closed or switched to another proposal until the apply ends.
- A project with many materialized components lays out faster on open, review, apply and in the MCP's plans, with the same result: a layout pass over several changed trees now settles the project once at its end, not once per tree.
- Accepting a change in the review of a large proposal answers right away, and opening, rejecting and applying are faster: the review's preview is only rebuilt when the set of changes to preview changes, not on every accept, it is held while the apply runs, and the full preview is shared with it. On a real project with a 1,915-change proposal, one accept went from about 0.8–1.25 s to about 15 ms, opening from about 0.9 s to about 0.4 s, and applying from about 0.9 s to about 0.3 s.

## Adicionado

- Test script R85 (Review of a large proposal with components): opening, accepting, rejecting and applying a proposal of about 2,000 changes, and **Exit review** and the exit dialog during the apply.

## Alterado

- The `dist/index.html` ceiling went up 16 KiB, from 3096576 to 3112960, by the budget rule; above the limits, `bug` #3843 for the owner to review.
