# Proposals record who decided each change — [Não lançado] (épico `epic/review-deciders`)

## Pendências

- `DeciderFaces` (`src/ui/review/DeciderFaces.tsx`): up to 3 `sm` avatars then "+N"; a `role="img"` named "Reviewed by Ana Costa and Marina Alves" with the counts in the tooltip. It sits on the Proposals row (after the counts) and in the review Details.
- "Reviewed by" in the review Details at the proposal level: the muted label and `DeciderFaces`, shown only when a decision has a `by`.
- The face in the change popover: the state line reads "Accepted by <face> Ana Costa" (`PersonTag`: `sm` avatar and bold name), and the closed line names who accepted and who applied.
- The face next to ✓ ✕ in What changes: an `sm` avatar named "Accepted by Ana Costa · <date>".
- The note's author: a line above the note text with the `PersonTag` and the date.
- New CSS classes in `src/theme/review.css`: `.decider-faces`, `.decider-faces-more`, `.decider-face`, `.review-reviewed-by`, `.person-tag`, `.review-note-author` (tokens only).
