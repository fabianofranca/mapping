# Proposals over perspectives — [Não lançado] (épico `epic/proposal-perspectives`)

## Pendências

- **Perspective picker** (`ui/PerspectivePicker.tsx`, PP4): loses its locked state in the review (the disabled trigger and the "The review shows Full. Leave it to switch." tooltip); it stays enabled during the review. PP5: in the Proposed view the rows carry a tag (`perspective-row-tag`, the same look as `page-row-tag`: "New / Changed / Deleted in this proposal"), a deleted row is disabled (`:disabled`, muted text, no hover), and "New perspective…" and "Manage perspectives…" are disabled while the review is open. The Current view lists the committed perspectives with no tag.
- **Perspective notices** (`ui/PerspectiveNotices.tsx`, PP4): one new text, `perspective.notice.deletedInProposal` ("{name} is deleted in this proposal."), reusing the existing canvas toast; the `review` notice reads "The review opens on Full. Switch perspective to compare." (no component change).
- **Review row** (`ui/review/ReviewRow.tsx`, PP5): a perspective change adds a "Perspective: <name>" label (`review-row-page` look) next to the page's; its title is the decision 16 text (`review.perspective.*`).
- **Review filters** (`ui/review/ReviewLevels.tsx`, PP5): a new `Choice` checkbox "Only “<name>”'s changes", shown while a perspective is open (and while the filter is on, so it can be cleared).

## Sincronização

Nothing written yet: the pending items above are written at the epic closing.

## Ficou sem gravar

None.
