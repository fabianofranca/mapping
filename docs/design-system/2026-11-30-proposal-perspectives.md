# Proposals over perspectives — 2026-11-30 (épico `epic/proposal-perspectives`)

## Pendências

- **Perspective picker** (`ui/PerspectivePicker.tsx`, PP4): loses its locked state in the review (the disabled trigger and the "The review shows Full. Leave it to switch." tooltip); it stays enabled during the review. PP5: in the Proposed view the rows carry a tag (`perspective-row-tag`, the same look as `page-row-tag`: "New / Changed / Deleted in this proposal"), a deleted row is disabled (`:disabled`, muted text, no hover), and "New perspective…" and "Manage perspectives…" are disabled while the review is open. The Current view lists the committed perspectives with no tag.
- **Perspective notices** (`ui/PerspectiveNotices.tsx`, PP4): one new text, `perspective.notice.deletedInProposal` ("{name} is deleted in this proposal."), reusing the existing canvas toast; the `review` notice reads "The review opens on Full. Switch perspective to compare." (no component change).
- **Review row** (`ui/review/ReviewRow.tsx`, PP5): a perspective change adds a "Perspective: <name>" label (`review-row-page` look) next to the page's; its title is the decision 16 text (`review.perspective.*`).
- **Review filters** (`ui/review/ReviewLevels.tsx`, PP5): a new `Choice` checkbox "Only “<name>”'s changes", shown while a perspective is open (and while the filter is on, so it can be cleared).

## Sincronização

Versão 129 of the **Mapping** artifact, recorded 2026-11-30 (all four pending items in one write, with the index last and `lastChange` filled in).

- **PerspectivePicker** (guide and preview): the locked state in the review (disabled trigger and the "The review shows Full. Leave it to switch." tooltip) is gone and the trigger stays enabled. New "In the review" paragraph: the list follows the Current | Proposed view; in Proposed each created, changed or deleted row carries the `.perspective-row-tag` tag (same look as `.page-row-tag`), the deleted row is disabled (`:disabled`, `color-text-muted` text, no hover), and "New perspective…" and "Manage perspectives…" are disabled while the review is open; Current lists the committed perspectives with no tag. In the preview the locked card gave way to two cards (Proposed and Current in the review), card `height` 900 to 1560.
- **Perspective notices** (`PerspectiveNotices`, no component of its own in the DS): new "Notices" paragraph in the PerspectivePicker guide with the three texts (deleted, the review notice and `perspective.notice.deletedInProposal`), all in the canvas toast; `src/ui/PerspectiveNotices.tsx` joined its code-references list.
- **ReviewRow** (guide and preview): new perspectives paragraph (the "Perspective: <name>" label as `.review-row-page` with `.review-row-perspective`, the two-line row through `.review-row-with-perspective`, the `review.perspective.*` texts); the preview gained a "perspective changes" block (moved and created rows), card `height` 2392 to 2600.
- **Review filters** (ReviewRow guide and preview): the "Only <name>'s changes" checkbox after "Revised only", shown only with a perspective open (or while the filter is on) and counted in "Filters · N"; the preview panel gained the checkbox (`min-height` 304px to 340px).
- **Context text:** `Layouts.md` (main bar row: locked in the review became free in the review, which opens on Full) and `Revisao.md` (one item under the behavior rules: perspectives in the review).

The CSS rules that `bundle.css` lacks (`.perspective-row-tag`, `.perspective-row-sub`, `.perspective-row-trail`, `.review-row-with-perspective`, `.review-row-perspective`) are declared in the `<style>` of the two previews, as other previews already do; `bundle.css` was not touched. Contrast checked in both themes with pairs already in use and no new token: `color-text-muted` on `color-surface` 6.0 (light) and 6.39 (dark); `color-accent-text` on `color-accent` 5.67 (light) and 6.76 (dark).

## Ficou sem gravar

None.
