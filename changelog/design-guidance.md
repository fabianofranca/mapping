# Design guidance (`design` rules, `get_design_guidance`) — [Não lançado] (épico `epic/design-guidance`, PR #3766, MCP 0.93.0, schema v29)

MCP minor, schema unchanged, component `formatVersion` 4 unchanged. Stage #3585. The title carries the provisional MCP version; the closing picks the next free number.

## Adicionado

- Neutral vocabulary (`src/model/vocabulary/`): `nameWords` and `singular` (the folded, singular words of a name), `VOCABULARY` (the `role`, `emphasis`, `field` and `token` groups of terms) and the matchers `readsAs`, `roleOfName`, `emphasisOf`, `tokenPurposeOf`, `isEmphasisField` and `synonymsOf` (the longest term wins, then the one that starts later in the name, then the table order). Pure code that the MCP reuses; nothing in the app imports it yet.
- Design rule index (`src/model/design/`): `DESIGN_TOPICS` (the twelve topics) and `DESIGN_RULES` (the 52 generic rules, eight of them `must`, with `id`, `topic`, `severity`, `text`, `params`, `inputs` and `audit`), with `designRule(id)` and `rulesOfTopic(topic)`. Ids are stable and append-only.
