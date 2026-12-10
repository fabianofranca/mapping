# Relation arrows, inline text formats and the mention chip: integrated delivery of #4300, #4558 and #4537 — [Não lançado] (épico `epic/arrows-inline-chips`, PR #4769, MCP 0.121.0, schema v30 unchanged)

## Alterado

- Stage in progress (#4300, with #4558 and #4537 absorbed): Relation arrows, inline text formats and the mention chip: integrated delivery of #4300, #4558 and #4537. The entries of each phase are added as the phases land.
- The Kotlin library `version` and its `formatVersion` move with the Relation type (workstream A, A3).
- The `dist/index.html` ceiling rose 16 KiB, from 3768320 to 3784704, by the budget rule; above the limits, `bug` #4781 for the owner to review.
- The `dist/index.html` ceiling rose 16 KiB, from 3784704 to 3801088, by the budget rule; above the limits, `bug` #4791 for the owner to review.

## Adicionado

- The arrow look on a type that applies to arrows (workstream A, A1): `arrows` is valid on an arrow-only or `["marking", "arrow"]` type and gains `start`, the markers `open-arrow`, `hollow-triangle`, `diamond` and `hollow-diamond`, `color` (`#RRGGBB` or a color token read in the arrow's drawing mode) and `variants` (an `enum` field picks the look); `arrowLook` resolves it (the arrow's own annotations first). Specialization `formatVersion` 40 (`ARROW_LOOKS_VERSION`), MCP 0.121.0.
- The canvas draws the arrow look (workstream A, A2): the markers at both ends (`open-arrow`, `hollow-triangle`, `diamond`, `hollow-diamond`, `dot`), the arrow's color, the label chip border in that color and the selection with the arrow's own markers; `data-arrows-markers` and `data-arrows-colored` on `.canvas-host`.
- The Kotlin library's **Relation** type, the `relations-kotlin.zip` example and script R100 (workstream A, A3 and A4).
- The mention face (`mentionFaceOf`, registered by `peopleLookupOf`), the avatar colors a component drawing uses (`PERSON_DRAWING_COLORS`) and the reserved `$mentionText.<key>` and `$mentionFaces` drawing values (`mentionDrawingValues`), the base of the mention chip on the note (C1, #4539).
- The mention chip in the `markdown` run item: each `@[email]` outside code in a note's text becomes a pill with the person's avatar (initials or photo) and current name, laid out as an unbreakable atom (`SceneTextRun.avatar`, `mentionChipGeometry`, `withAlpha` exported); no format key added (C2, #4540).
- The inline text formats key (workstream B, B1): `inlineFormats` at the specialization root declares the tag tables of a marked-up text (delimiters, entities and tags with `style`, `before`, `after`, `hide` or an `icon`), checked under the delivery's `formatVersion` (no number of its own) and outside the version contract.
- The `markup` run item (workstream B, B2): `{ "markup": <text>, "format": "<id>" }` in a text node's `runs` reads a marked-up text through an inline format (`inlineFormats`) and expands into ordinary text and icon runs beside the runs tables and the `markdown` item (tags with `style`, `before`, `after`, `hide` or an `icon`, the cascade, each tag occurrence its own attribute scope, entities, BBCode delimiters, the limits of 1000 pieces and 32 open tags). The engine warns `unknown tag: <name>`, `unknown inline format: <id>` and `markup limited…`; `markup is not a run: use it in runs` and `resolvedInlineFormats` in the file are refused. The component stays at `formatVersion` 4; `docs/component.schema.json`, `docs/COMPONENT-FORMAT.md` and the `spec-author` skill follow.
