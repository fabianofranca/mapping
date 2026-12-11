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

Gravado no artefato **Mapping** on 2026-12-11: version 170 (content and index in one call, with the `lastChange`). Recorded: guides and one static pt-BR preview each (light and dark themes side by side) for `DeciderFaces` (the Proposals row, "Reviewed by" in the review Details, the "+N"), `PersonTag` (the change popover's "Accepted by" line and the closed line), `DecisionFace` (the face beside ✓ ✕ in What changes) and `NoteAuthor` (the note's author line, `.review-note-author`); one short paragraph in the guides of `ProposalRow`, `WhatChanges`, `ChangePopover` and `NoteField`; and `.decider-faces`, `.decider-faces-more`, `.decider-face`, `.review-reviewed-by`, `.person-tag` and `.review-note-author` in `bundle.css` (tokens only). Contrast checked in both themes: text and muted text on `color-surface` (16.6 and 6.0 light, 13.6 and 6.4 dark) and the initials on `color-avatar-*` (5.3 or more). The face circle against `color-surface` in the dark theme is 2.6 to 3.1:1; it is never the only cue and the `Avatar` pair is unchanged. No token and no icon added; no file deleted.
