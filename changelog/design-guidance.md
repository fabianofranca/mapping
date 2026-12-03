# Design guidance (`design` rules, `get_design_guidance`) — [Não lançado] (épico `epic/design-guidance`, PR #3766, MCP 0.93.0, schema v29)

MCP minor, schema unchanged, specialization `formatVersion` 29 (new), component `formatVersion` 4 unchanged. Stage #3585. The title carries the provisional MCP version; the closing picks the next free number.

## Adicionado

- Neutral vocabulary (`src/model/vocabulary/`): `nameWords` and `singular` (the folded, singular words of a name), `VOCABULARY` (the `role`, `emphasis`, `field` and `token` groups of terms) and the matchers `readsAs`, `roleOfName`, `emphasisOf`, `tokenPurposeOf`, `isEmphasisField` and `synonymsOf` (the longest term wins, then the one that starts later in the name, then the table order). Pure code that the MCP reuses; nothing in the app imports it yet.
- Specialization `formatVersion` 29 (`src/model/specDesign.ts`): the `design` section at the root of a specialization (the spacing scale and screen margin, the type roles, the primary actions, and `rules`: a library's own `lib.<id>` rules and changes to generic rules with a required reason) and `topics` on an entry of a library's `documents`. The section is kept as written (`$tokens` and `$token` references unresolved) and is outside the version contract (`diffSpecs` ignores it). Two warnings never block: `design-unknown-rule` and `design-unknown-param`, because the catalog of rules grows with the MCP version. Below 29 the keys are `only allowed with formatVersion 29`; an older app or MCP reads the file as a newer version and does not apply it.
- Design rule index (`src/model/design/`): `DESIGN_TOPICS` (the twelve topics) and `DESIGN_RULES` (the 52 generic rules, eight of them `must`, with `id`, `topic`, `severity`, `text`, `params`, `inputs` and `audit`), with `designRule(id)` and `rulesOfTopic(topic)`. Ids are stable and append-only.
- Design guide (`src/model/design/guide/`, `src/model/design/guideText.ts`) and its MCP resource `mapping-docs://DESIGN-GUIDE.md` (name `design-guide`, title "Design guide"): the long text of the 52 rules — why it matters, how to check it in Mapping terms, a good and a bad example on the Team screen of the shared `ui` library, and the WCAG 2.2 criterion of the eight `must` rules — and a summary of each of the twelve topics, rendered as markdown by `renderDesignGuide()`. The text stays out of the app's bundle: only `mcp/` and the tests import it.

## Alterado

- The `dist/index.html` ceiling went up 48 KiB, from 3096576 to 3145728 bytes, by the budget rule (DG2: 31455 bytes over; the `design` checks, their messages and the Help text of `formatVersion` 29 ship in the app); above the limits, `bug` #3800 for the owner to review.
