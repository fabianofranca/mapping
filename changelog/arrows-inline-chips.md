# Relation arrows, inline text formats and the mention chip: integrated delivery of #4300, #4558 and #4537 — [Não lançado] (épico `epic/arrows-inline-chips`, PR #4769, MCP 0.121.0, schema v30 unchanged)

## Alterado

- Stage in progress (#4300, with #4558 and #4537 absorbed): Relation arrows, inline text formats and the mention chip: integrated delivery of #4300, #4558 and #4537. The entries of each phase are added as the phases land.
- The Kotlin library moves to `version` 6 and `formatVersion` 40 with the Relation type (workstream A, A3); the update from version 5 is additive (one new type, no migration step); `examples/suggestions-kotlin.zip` is regenerated with it.
- The `dist/index.html` ceiling rose 16 KiB, from 3768320 to 3784704, by the budget rule; above the limits, `bug` #4781 for the owner to review.
- The `dist/index.html` ceiling rose 16 KiB, from 3784704 to 3801088, by the budget rule; above the limits, `bug` #4791 for the owner to review.

## Adicionado

- The arrow look on a type that applies to arrows (workstream A, A1): `arrows` is valid on an arrow-only or `["marking", "arrow"]` type and gains `start`, the markers `open-arrow`, `hollow-triangle`, `diamond` and `hollow-diamond`, `color` (`#RRGGBB` or a color token read in the arrow's drawing mode) and `variants` (an `enum` field picks the look); `arrowLook` resolves it (the arrow's own annotations first). Specialization `formatVersion` 40 (`ARROW_LOOKS_VERSION`), MCP 0.121.0.
- The canvas draws the arrow look (workstream A, A2): the markers at both ends (`open-arrow`, `hollow-triangle`, `diamond`, `hollow-diamond`, `dot`), the arrow's color, the label chip border in that color and the selection with the arrow's own markers; `data-arrows-markers` and `data-arrows-colored` on `.canvas-host`.
- The Kotlin library's **Relation** type (workstream A, A3): the first arrow-only type of a distributed library, with the six kinds `extends`, `implements`, `composition`, `aggregation`, `association` and `dependency` drawn by `arrows.variants` from the `kind` field (a hollow triangle, a diamond, a hollow diamond, a dot and an open arrow, in the `accent-interface`, `accent-class` and `muted` tokens), its document `docs/relation.md` and the "Relations" section of `docs/conventions.md`; the `examples/relations-kotlin.zip` example (twelve cards and six named arrows, `npm run build:relations-kotlin`); script R100 comes with A4.
- The mention face (`mentionFaceOf`, registered by `peopleLookupOf`), the avatar colors a component drawing uses (`PERSON_DRAWING_COLORS`) and the reserved `$mentionText.<key>` and `$mentionFaces` drawing values (`mentionDrawingValues`), the base of the mention chip on the note (C1, #4539).
- The mention chip in the `markdown` run item: each `@[email]` outside code in a note's text becomes a pill with the person's avatar (initials or photo) and current name, laid out as an unbreakable atom (`SceneTextRun.avatar`, `mentionChipGeometry`, `withAlpha` exported); no format key added (C2, #4540).
- The inline text formats key (workstream B, B1): `inlineFormats` at the specialization root declares the tag tables of a marked-up text (delimiters, entities and tags with `style`, `before`, `after`, `hide` or an `icon`), checked under the delivery's `formatVersion` (no number of its own) and outside the version contract.
