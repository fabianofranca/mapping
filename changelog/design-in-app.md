# Design in the app — [Não lançado] (épico `epic/design-in-app`, PR #4915, MCP 0.121.0, schema v30 unchanged)

## Adicionado

- Design rule and topic texts in pt-BR (`src/i18n/design.ts`), `catalogDesign(catalog)` (the library's values, own rules and the generic rules by topic with the library's changes) and `topics` on `CatalogDocument` (phase B1, #4834).
- The audit's findings and skips carry their text as model messages (`messageText`, `hintText`, catalog `src/model/messages/design.ts`, pt-BR in `modelMessagesTemplatesPtBR.ts`); `message` and `hint` and every MCP answer stay byte-identical (phase A1, #4837).
- On-demand design audits in the store (`src/store/designAudit.ts`, `design` in the editor context): the review's new findings per changed container and a container's full audit, run only when asked and memoized by the project objects they read (phase A3, #4839).
- The Catalog's "Design rules" page: a list entry next to "File formats" and a read-only page with the library's four values and their source, its own rules and the generic rules by topic with the library's changes and reasons, in both languages (phase B2, #4835; script R117).
- New design check `overlap` and rule `layout.no-overlap` (`should`, `tolerance: 1`): two sibling components whose rectangles intersect by more than the tolerance on both axes are listed by `audit_container` and the plan; an anchored, decorative or floating one and the children of a slot with no layout of its own are not counted. MCP 0.121.0 (phase C1, #4842).
- The proposal review's "Design" group: below the description, collapsed by default, the new design findings per changed container (severity, message and hint in both languages, rule sentence, basis, "cited in the description"), a click selects the marking; a finding's text lives in `src/ui/designFindingText.ts` (phase A4, #4840; script R116).
- New design check `contrast-parts-low` for `color.non-text-contrast` (`must`, `min: 3`): the border, fill or icon of an interactive control against what is around it, in each drawing mode `audit_container` reads; the `ui` fixture search field gets an outline stroke (phase C2, #4843).
- A container's Details has a Design section, closed by default, that audits the screen as it is when opened: the findings (`must` first, a click selects all their markings) and the skipped checks with their reasons (phase A5, #4841).

## Alterado

- The `dist/index.html` ceiling rose 16 KiB, from 3768320 to 3784704, by the budget rule; above the limits, `bug` #4934 for the owner to review
- The `dist/index.html` ceiling rose 32 KiB, from 3784704 to 3817472, by the budget rule; above the limits, `bug` #4952 for the owner to review
- The containers a change touched and the new findings of each (`changedContainers`, `containerNews`, the plan's check list and order) live in the model (`src/model/design/audit/news.ts`); the MCP `design` key reads them and every answer stays byte-identical (phase A2, #4838).
- A library document's page shows its design topics by name, and the Catalog's Design rules page lists under each topic the documents that speak about it and opens them; the Catalog search does not change (phase B3, #4836).
- The `dist/index.html` ceiling rose 32 KiB, from 3817472 to 3850240, by the budget rule (phase A3, on top of B2's raise); above the limits, `bug` #4958 for the owner to review
- The `dist/index.html` ceiling rose 16 KiB, from 3850240 to 3866624, by the budget rule (phase A5); above the limits, `bug` #4990 for the owner to review
- Integration (phase INT, #4844): with every phase merged, the full gates and `npm run test:e2e` pass; `dist/index.html` holds none of the guide's long text (`**How to check.**` count 0) and measures 3908829 bytes, 93505 bytes (91.3 KiB) over `main` (3815324), 6947 bytes under the ceiling of 3915776; the round is R80, R116 and R117 (32 steps).
