# Relation arrows, inline text formats and the mention chip: integrated delivery of #4300, #4558 and #4537 — 2026-12-10 (épico `epic/arrows-inline-chips`)

## Pendências

- Canvas arrow markers (A2): every marker (`arrow`, `open-arrow`, `hollow-triangle`, `diamond`, `hollow-diamond`, `dot`) takes the head's on-screen size (`--size-arrow-head`); the start marker points out along the first segment, the end one along the last; hollow markers are outlined only, with the path trimmed behind them.
- Arrow colors (A2): the look color paints the body, the markers and, around them, the usual halo; a dashed body keeps 6 on and 4 off. An arrow with no look color is drawn as before.
- Label chip border (A2): the chip keeps the canvas label tokens and gains a border in the arrow's color, as wide as `--size-arrow-stroke`; without a color it keeps today's border.
- The selected arrow's highlight draws its own markers in `--cv-arrow-select`.
- Mention chip on the canvas (C3, `src/canvas/components/mentionAvatar.ts`, `componentLayer.ts`): a note with a `mentions` field draws each `@[email]` as a pill inside the component drawing: line height + 2 tall, fully rounded, the run's color at alpha 0.12 behind it, a circle of height − 4 with the photo or the white initials on the person's drawing color (the light `color-avatar-*` values, `src/model/personDrawingColors.ts`), and the name at weight 600; it never breaks across lines.
- Inline text formats (B2, `markup` run item): a text node's `runs` can read a marked-up text (HTML-like or BBCode-like) through the specialization's `inlineFormats`; the drawing shows bold, italic, color, links and icons from the declared tags. No token or measure is new.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-10: versions 165 (content) and 166 (index, last, `lastChange` set). Written in two calls, the index read again right before its own: the guides `Arrow` (start and end markers, look color, label chip border, selection markers, the Relation type of the Kotlin library), `MentionChip` (new section "No canvas") and `ComponentDrawing` (mentions and `markup` runs). Checked against the code first (`src/canvas/arrowGeometry.ts`, `renderers/arrows.ts`, `overlay.ts`, `components/mentionAvatar.ts`, `src/model/arrowLook.ts`, `personDrawingColors.ts`). No token or icon was added and no DS file was deleted. The artifact page itself was not opened.

## Ficou sem gravar

- The `Arrow` preview (`project/components/Arrow/preview.html`) does not show the new markers, the colored look, the label chip border or the selected arrow's own markers. Motivo: the preview is a static SVG rendition drawn with the app's own geometry functions (`arrowGeometry.ts`); the new marker shapes and the trimmed path need that geometry hand-ported, and it could not be checked against the app here, so only the guide was written.
- The `MentionChip` preview does not show the chip as drawn on the canvas (photo and initials on the drawing colors, the 0.12 alpha background). Motivo: the canvas chip is a Konva drawing, not the interface component; a static card of it would be an unchecked imitation.
- Contrast of the `Arrow` look color over photos was not measured. Motivo: the color comes from the specialization author, not from a token, so there is no fixed pair to compute; the guide says the halo keeps it readable.
