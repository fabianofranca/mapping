# The rich note — notes library version 9 with a kind chip, formatted text, links, card looks, the note's table and a dashed arrow — [Não lançado] (épico `epic/rich-note`, PR #4640, MCP 0.112.0, schema v30 unchanged)

## Adicionado

- `arrows` on an annotation type, in the new specialization `formatVersion`: the look of the arrows that touch its markings (`line` solid or dashed, `end` arrow, dot or none), read from the first annotation of the arrow's `from` marking whose type declares it, else the `to` marking's; drawing only, outside the version contract, and the project schema is unchanged.
- The `markdown` item in a component's `runs` (#4197): `{ "markdown": <text expression>, "strong"?, "em"?, "code"?, "link"? }` turns restricted markdown into runs (bold, italic, code, link labels, list lines) where the item stands, in the canvas, the MCP image and the measurement alike; component `formatVersion` stays 4.

## Alterado

- Stage in progress (#4150): The rich note — notes library version 9 with a kind chip, formatted text, links, card looks, the note's table and a dashed arrow. The entries of each phase are added as the phases land.
