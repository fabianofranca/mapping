# Proposals record who decided each change — 2026-12-11 (épico `epic/review-deciders`)

## Pendências

- `DeciderFaces` (`src/ui/review/DeciderFaces.tsx`): up to 3 `sm` avatars then "+N"; a `role="img"` named "Reviewed by Ana Costa and Marina Alves" with the counts in the tooltip. It sits on the Proposals row (after the counts) and in the review Details.
- "Reviewed by" in the review Details at the proposal level: the muted label and `DeciderFaces`, shown only when a decision has a `by`.
- The face in the change popover: the state line reads "Accepted by <face> Ana Costa" (`PersonTag`: `sm` avatar and bold name), and the closed line names who accepted and who applied.
- The face next to ✓ ✕ in What changes: an `sm` avatar named "Accepted by Ana Costa · <date>".
- The note's author: a line above the note text with the `PersonTag` and the date.
- New CSS classes in `src/theme/review.css`: `.decider-faces`, `.decider-faces-more`, `.decider-face`, `.review-reviewed-by`, `.person-tag`, `.review-note-author` (tokens only).

Components and previews to record in the Mapping design-system artifact: `DeciderFaces` (the Proposals row and the review Details, with the "+N" and the "Reviewed by" label), `PersonTag` (avatar and bold name, used in the change popover's "Accepted by" line and the closed line, and in the note's author line), the face beside the accept and reject marks in What changes, and the note's author line (`.review-note-author`). Each needs one static preview in pt-BR with the light and dark themes. No token and no icon is added.

## Sincronização

Not written to the Mapping design-system artifact: the closing session has no access to it. The pending list above is the whole delta; the epic adds no token and no icon.

## Ficou sem gravar

- The Mapping artifact's guides and previews for `DeciderFaces`, `PersonTag`, the face in What changes and the note's author line. Motivo: the closing session has no write access to the design-system artifact; the pending list above says what to record.
- `bundle.css` of the artifact: `.decider-faces`, `.decider-faces-more`, `.decider-face`, `.review-reviewed-by`, `.person-tag` and `.review-note-author` are not in it. Motivo: they come with the previews, which are not written.
