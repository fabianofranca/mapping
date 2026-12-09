# The rich note — notes library version 9 with a kind chip, formatted text, links, card looks, the note's table and a dashed arrow — [Não lançado] (épico `epic/rich-note`, PR #4640, MCP 0.112.0, schema v30 unchanged)

## Adicionado

- `arrows` on an annotation type, in the new specialization `formatVersion`: the look of the arrows that touch its markings (`line` solid or dashed, `end` arrow, dot or none), read from the first annotation of the arrow's `from` marking whose type declares it, else the `to` marking's; drawing only, outside the version contract, and the project schema is unchanged.
- The `markdown` item in a component's `runs` (#4197): `{ "markdown": <text expression>, "strong"?, "em"?, "code"?, "link"? }` turns restricted markdown into runs (bold, italic, code, link labels, list lines) where the item stands, in the canvas, the MCP image and the measurement alike; component `formatVersion` stays 4.
- The `action: { "open": <text> }` node key (#4200): a node that is a link, live for an absolute `http(s)://` address or a `mapping://` reference. On the app canvas it opens only on the selected marking (a click without a drag; a drag still moves it), an external link in a new tab and a `mapping://` reference by going to the item; the viewer gains `onLink(href)`. The MCP draws as before. Component `formatVersion` stays 4.
- Notes library version 9, the rich note (#4201): the `note` offers a **Card** (`sticky`, `light`, `dark` or `compact`), the **Accent** and **Icon** of the look (in a "Look" group), formatted **Text** (bold, code, lists, link labels), **Links** rows that open on the selected note and a kind chip that shows only when the annotation has a style; an arrow from a note is dashed with a dot. The package gains an icon set (`icons.json`, twelve files) and moves to specialization `formatVersion` 36; the update from version 8 is additive and a version 8 note draws in the same boxes (the text is now markdown: a line starting with `- ` becomes a bullet, and a heading or quote marker at the start of a line is no longer drawn).

## Alterado

- Ceiling of `dist/index.html` went up 16 KiB, from 3604480 to 3620864 bytes, by the budget rule; above the limits, bug #4683 for the owner to review.
- Ceiling of `dist/index.html` went up 32 KiB, from 3620864 to 3653632 bytes, by the budget rule (the notes library at version 9 is embedded in the build); above the limits, bug #4690 for the owner to review.
- Stage in progress (#4150): The rich note — notes library version 9 with a kind chip, formatted text, links, card looks, the note's table and a dashed arrow. The entries of each phase are added as the phases land.
