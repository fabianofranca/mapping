# Notes library: the note's author and date footer — [Não lançado] (épico `epic/marking-authorship`, PR #5072, MCP 0.126.0, schema v31)

- Stage in progress (#4196). The entries of each phase are added as the phases land.

## Alterado

- Schema v31 (AU1, #4879): a marking and an arrow gain the optional `created` and `edited` (`{ by?: { name, email }, at }`, absent when unknown, never `null`), written last in that order; `src/model/authorship.ts` holds `Signer`, `AuthorStamp`, `stampAuthorship` (creation, and an edit of the name or of an annotation; geometry, lock, order and the settle never count) and `editedBySomeoneElse`. The v30 → v31 migration only bumps the number, an older app opens a v31 project read-only, and nothing in the app writes the stamps yet (AU2 wires the store). The MCP version is raised to 0.126.0 (provisional) and the tests, the example project and the script rows that asserted schema 30 now assert 31.

## Adicionado

- The MCP (AU3, #4881): `get_marking` of a marking and of an arrow returns `created` and `edited` as stored (`by` absent when unknown, each key only when present); `list_markings` rows are unchanged and the MCP never writes the stamps. The guide, `docs/MCP.md` and `docs/MODEL.md` say so.
