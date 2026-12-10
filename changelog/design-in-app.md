# Design in the app — [Não lançado] (épico `epic/design-in-app`, PR #4915, MCP 0.121.0, schema v30 unchanged)

## Adicionado

- Design rule and topic texts in pt-BR (`src/i18n/design.ts`), `catalogDesign(catalog)` (the library's values, own rules and the generic rules by topic with the library's changes) and `topics` on `CatalogDocument` (phase B1, #4834).
- The audit's findings and skips carry their text as model messages (`messageText`, `hintText`, catalog `src/model/messages/design.ts`, pt-BR in `modelMessagesTemplatesPtBR.ts`); `message` and `hint` and every MCP answer stay byte-identical (phase A1, #4837).
- On-demand design audits in the store (`src/store/designAudit.ts`, `design` in the editor context): the review's new findings per changed container and a container's full audit, run only when asked and memoized by the project objects they read (phase A3, #4839).
- New design check `overlap` and rule `layout.no-overlap` (`should`, `tolerance: 1`): two sibling components whose rectangles intersect by more than the tolerance on both axes are listed by `audit_container` and the plan; an anchored, decorative or floating one and the children of a slot with no layout of its own are not counted. MCP 0.121.0 (phase C1, #4842).

## Alterado

- The `dist/index.html` ceiling rose 16 KiB, from 3768320 to 3784704, by the budget rule; above the limits, `bug` #4934 for the owner to review
- The containers a change touched and the new findings of each (`changedContainers`, `containerNews`, the plan's check list and order) live in the model (`src/model/design/audit/news.ts`); the MCP `design` key reads them and every answer stays byte-identical (phase A2, #4838).
- The `dist/index.html` ceiling rose 48 KiB, from 3784704 to 3833856, by the budget rule; above the limits, `bug` #4958 for the owner to review
