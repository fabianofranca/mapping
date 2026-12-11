# Notes library: the note's author and date footer — [Não lançado] (épico `epic/marking-authorship`, PR #5072, MCP 0.126.0, schema v31)

- Stage in progress (#4196). The entries of each phase are added as the phases land.

## Adicionado

- Authorship of markings and arrows (AU2, #4880): who created and who last changed the content (the name and the annotations), from the identity of the open project (the chosen profile, else the Settings identity, else dates only). The store stamps every change before the layout; a gesture stamps once; a paste or a duplicate is a new creation; project-wide actions (a library update, a style edit, a pack deletion) record no edits; the git merge merges the stamps.

## Alterado

- Schema v31 (AU1, #4879): a marking and an arrow gain the optional `created` and `edited` (`{ by?: { name, email }, at }`, absent when unknown, never `null`), written last in that order; `src/model/authorship.ts` holds `Signer`, `AuthorStamp`, `stampAuthorship` (creation, and an edit of the name or of an annotation; geometry, lock, order and the settle never count) and `editedBySomeoneElse`. The v30 → v31 migration only bumps the number, an older app opens a v31 project read-only, and nothing in the app writes the stamps yet (AU2 wires the store). The MCP version is raised to 0.126.0 (provisional) and the tests, the example project and the script rows that asserted schema 30 now assert 31.

## Adicionado

- Details shows who created and who last edited a marking or an arrow (AU4, #4882): under the identity block, "Created by \<face\> Name · \<when\>" and, once edited, "Edited by \<face\> Name · \<when\>". A profile with the stamped email gives its current name and photo; without one, the stored name and the initials show; a stamp with no person reads "Created \<when\>" with no face; a marking without stamps shows nothing. The date is the short relative one, with the full date as the tooltip, in the interface language.
- The `$author.*` and `$editor.*` pseudo-fields (AU5, #4883): a component (`formatVersion` 4, no new version) reads `$author.name`, `$author.mention` and `$author.date` of the marking's creator and the same three for the last edit, set only when someone else edited; the date is `YYYY-MM-DD` in the local time zone, all are empty without stamps and in a preview, and a bare `$author.mention` in a `markdown` run item draws the person's chip. Any other `$author.<x>` is `field does not exist`; before `formatVersion` 4 they are `only allowed with formatVersion 4`; an older app refuses a library that uses them.
- The MCP (AU3, #4881): `get_marking` of a marking and of an arrow returns `created` and `edited` as stored (`by` absent when unknown, each key only when present); `list_markings` rows are unchanged and the MCP never writes the stamps. The guide, `docs/MCP.md` and `docs/MODEL.md` say so.
- The note's author footer and the **Author** toggle (AU6, #4884): the sticky, light and dark looks of the notes library's `note` end with one line, the creator's chip and the creation date, plus "edited by \<name\>" (or "edited \<date\>" when there is no name) when someone else changed it last. The new `author` field (`show` or `hide`, empty shows, in the **Look** group) hides it; the compact look and the Palette's preview never draw it. A note without authorship draws exactly as before, and the note keeps its `width` × `height`: the footer takes its room from the content above, and a note shorter than 96 high leaves it out so the title and text stay.

## Alterado

- The notes library moves to version 12 (AU6, #4884), at `formatVersion` 39: the change is additive, with no migration entry, and every project updates to it on opening.

## Adicionado

- Script R124 (AU7, #4885): "Authorship of markings and the note's author footer", 12 steps in block 1 of the full round: the v30 to v31 migration, a note's `created` and `edited`, Bruno's edit and the creator's own, move and resize, the **Author** toggle, a paste, no identity, undo, a proposal applied in the review, a style edit, and `get_marking`'s fields.
