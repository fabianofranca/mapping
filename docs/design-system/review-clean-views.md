# Proposal review: Before and After show the project clean, and created items lose the green tint — [Não lançado] (épico `epic/review-clean-views`)

## Pendências

- **`CanvasMarking` and `Container` (review marks, no fill):** the review marks (outlines, ghosts, badges, labels, the created image's frame) are drawn only in **Both**; **Before** and **After** draw the project exactly as outside the review, and selection works as in any view. A created marking or image keeps the solid `cv-review-in` outline and the `created` badge with **no fill** (the tint at `opacity-dimmed` is gone, so a component's drawing shows whole), and the quick review's ghost lays no flat fill over its drawings. The rejected update/removal cue (dotted, faded, ✕, Before only) is gone. The `--opacity-dimmed` token stays. Files: `src/canvas/reviewMarks.ts`, `src/canvas/renderers/markings.ts`, `src/canvas/renderers/review.ts`, `src/canvas/renderers/ghostBody.ts`, `src/canvas/theme.ts`; proof: `tests/canvas/reviewMarks.test.ts`, `tests/canvas/renderers/review.test.ts`, `tests/canvas/CanvasControllerProposed.test.ts`, `tests/canvas/CanvasControllerQuickReview.test.ts`. Update the review section of `Canvas.md`.
- **Review legend (`ReviewCanvasControls.tsx`):** the Created swatch has no tint (`LegendSwatch` lost its `tint` prop, `.legend-swatch-tint` is gone from `src/theme/review.css`); the Created row reads "Created: solid outline and + badge"; a new line "Marks show only in Both; Before and After show the project without them." comes before the note, with the toggle's own labels (Ours / Theirs in a merge review). Files: `src/ui/review/ReviewCanvasControls.tsx`, `src/theme/review.css`, `src/i18n/review.ts`; proof: `tests/components/review/reviewLegend.test.tsx`, `tests/components/review/mergeReview.test.tsx`. Update the legend in `Revisao.md`.

## Sincronização

None yet.

## Ficou sem gravar

None yet.
