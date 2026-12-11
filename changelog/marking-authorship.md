# Notes library: the note's author and date footer — [Não lançado] (épico `epic/marking-authorship`, PR #5072, MCP 0.126.0, schema v31)

- Stage in progress (#4196). The entries of each phase are added as the phases land.

## Adicionado

- Authorship of markings and arrows (AU2, #4880): who created and who last changed the content (the name and the annotations), from the identity of the open project (the chosen profile, else the Settings identity, else dates only). The store stamps every change before the layout; a gesture stamps once; a paste or a duplicate is a new creation; project-wide actions (a library update, a style edit, a pack deletion) record no edits; the git merge merges the stamps.

## Alterado

- Schema v31 (AU1, #4879): a marking and an arrow gain the optional `created` and `edited` (`{ by?: { name, email }, at }`, absent when unknown, never `null`), written last in that order; `src/model/authorship.ts` holds `Signer`, `AuthorStamp`, `stampAuthorship` (creation, and an edit of the name or of an annotation; geometry, lock, order and the settle never count) and `editedBySomeoneElse`. The v30 → v31 migration only bumps the number, an older app opens a v31 project read-only, and nothing in the app writes the stamps yet (AU2 wires the store). The MCP version is raised to 0.126.0 (provisional) and the tests, the example project and the script rows that asserted schema 30 now assert 31.
