# Proposal review slow on large proposals; Exit review enabled while applying — [Não lançado] (épico `epic/review-speed`, PR #3765, MCP 0.91.1, schema v29)

MCP patch, schema unchanged. Stage #3750. The title carries the provisional MCP version; the closing picks the next free number.

## Corrigido

- **Exit review** and the exit dialog's **Exit anyway** are disabled while the accepted changes are applying, and the review cannot be closed or switched to another proposal until the apply ends.
- A project with many materialized components lays out faster on open, review, apply and in the MCP's plans, with the same result: a layout pass over several changed trees now settles the project once at its end, not once per tree.
